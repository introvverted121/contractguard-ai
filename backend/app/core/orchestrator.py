import asyncio
import logging
import time
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any, Literal

from app.core.kb import KnowledgeBase
from app.core.llm import LLMGateway, LLMOutputError
from app.core.prompts import build_deep_audit_messages, build_triage_messages
from app.core.retriever import HybridRetriever
from app.core.rule_tools import run_rules
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.core.verifier import allowed_keys, feedback_message, finalize, verify
from app.models import (
    Clause,
    ClauseAudit,
    ClauseAuditLLM,
    ClauseTrace,
    ContractType,
    GlobalFacts,
    MissingClause,
    RetrievalMode,
    RetrievedChunk,
    RuleFinding,
    TriageResult,
    Usage,
)

logger = logging.getLogger(__name__)


@dataclass
class AuditConfig:
    retrieval: Literal["hybrid", "bm25", "none"] = "hybrid"
    use_rules: bool = True
    use_verifier: bool = True
    use_triage: bool = True
    max_deep: int = 12
    concurrency: int = 5
    per_call_timeout: float = 60.0


@dataclass
class AuditEvent:
    event: str
    data: dict[str, Any]


def _sum_usage(a: Usage, b: Usage) -> Usage:
    return Usage(
        prompt_tokens=a.prompt_tokens + b.prompt_tokens,
        completion_tokens=a.completion_tokens + b.completion_tokens,
    )


def _expected_retrieval_mode(
    config: AuditConfig, gateway: LLMGateway, kb: KnowledgeBase
) -> RetrievalMode:
    if config.retrieval == "none":
        return "none"
    if (
        config.retrieval == "hybrid"
        and gateway.embed_model is not None
        and gateway.embed_model in kb.vectors
    ):
        return "hybrid"
    return "bm25_enhanced_fallback"


async def _audit_one(
    clause: Clause,
    contract_type: ContractType,
    facts: GlobalFacts,
    retrieved: list[RetrievedChunk],
    clause_findings: list[RuleFinding],
    retrieval_mode: RetrievalMode,
    gateway: LLMGateway,
    kb: KnowledgeBase,
    config: AuditConfig,
    sem: asyncio.Semaphore,
) -> tuple[AuditEvent, Usage]:
    """对单条疑似条款执行深审、防幻觉校验与必要时 1 次自修正重试。"""
    t0 = time.perf_counter()
    usage = Usage()
    async with sem:
        try:
            msgs = build_deep_audit_messages(clause, contract_type, facts, retrieved, clause_findings)
            out, u1 = await asyncio.wait_for(
                gateway.chat_json(msgs, ClauseAuditLLM),
                timeout=config.per_call_timeout,
            )
            usage = _sum_usage(usage, u1)
            raw_citations = list(out.citations)
            allowed = allowed_keys(retrieved, clause_findings, kb.registry)
            retried = False

            if config.use_verifier:
                issues = verify(out, clause, allowed, clause_findings, kb.registry)
                if issues:
                    retried = True
                    retry_msgs = [
                        *msgs,
                        {"role": "assistant", "content": out.model_dump_json()},
                        {"role": "user", "content": feedback_message(issues, allowed, kb.registry)},
                    ]
                    try:
                        out2, u2 = await asyncio.wait_for(
                            gateway.chat_json(retry_msgs, ClauseAuditLLM),
                            timeout=config.per_call_timeout,
                        )
                        usage = _sum_usage(usage, u2)
                        out = out2
                        issues = verify(out, clause, allowed, clause_findings, kb.registry)
                    except (TimeoutError, LLMOutputError) as exc:
                        logger.warning("条款 %s 自修正重试失败，沿用首次结果剥离: %s", clause.clause_id, exc)

                fields, rep = finalize(
                    out,
                    clause,
                    issues,
                    allowed,
                    clause_findings,
                    kb.registry,
                    retried=retried,
                    enforce_whitelist=True,
                )
            else:
                fields, rep = finalize(
                    out,
                    clause,
                    [],
                    allowed,
                    clause_findings,
                    kb.registry,
                    retried=False,
                    enforce_whitelist=False,
                )

            if fields["risk_level"] in ("low", "safe"):
                fields["negotiation"] = None

            latency_ms = int((time.perf_counter() - t0) * 1000)
            trace = ClauseTrace(
                retrieval_mode=retrieval_mode,
                retrieved=retrieved,
                rule_findings=clause_findings,
                verifier=rep,
                raw_citations=raw_citations,
                latency_ms=latency_ms,
                usage=usage,
            )
            audit = ClauseAudit(clause_id=clause.clause_id, trace=trace, **fields)
            return AuditEvent("clause_result", audit.model_dump()), usage
        except Exception as exc:  # noqa: BLE001 - 单条条款失败必须隔离，禁止中断整份审查
            logger.warning("条款 %s 审查失败: %s", clause.clause_id, exc)
            return (
                AuditEvent(
                    "error",
                    {
                        "code": "clause_failed",
                        "clause_id": clause.clause_id,
                        "message": str(exc) or type(exc).__name__,
                    },
                ),
                usage,
            )


def _find_missing_clauses(
    normalized_text: str, contract_type: ContractType, kb: KnowledgeBase
) -> list[MissingClause]:
    missing: list[MissingClause] = []
    for item in kb.required.get(contract_type, []):
        if not any(kw in normalized_text for kw in item.keywords):
            missing.append(
                MissingClause(
                    item_id=item.item_id,
                    name=item.name,
                    why=item.why,
                    suggestion=item.suggestion,
                    severity=item.severity,  # type: ignore[arg-type]
                )
            )
    return missing


async def run_audit(
    text: str,
    contract_type: ContractType,
    gateway: LLMGateway,
    kb: KnowledgeBase,
    config: AuditConfig | None = None,
) -> AsyncIterator[AuditEvent]:
    """执行完整两阶段合同避坑审查并流式产出 SSE 事件。"""
    config = config or AuditConfig()
    t_start = time.perf_counter()
    total_usage = Usage()
    request_id = uuid.uuid4().hex[:12]

    normalized = normalize_text(text)
    clauses = split_clauses(normalized)
    clause_map = {c.clause_id: c for c in clauses}

    yield AuditEvent(
        "meta",
        {
            "request_id": request_id,
            "contract_type": contract_type,
            "retrieval_mode": _expected_retrieval_mode(config, gateway, kb),
            "chat_model": gateway.chat_model,
        },
    )
    yield AuditEvent(
        "clauses",
        {
            "normalized_text": normalized,
            "clauses": [c.model_dump() for c in clauses],
        },
    )

    eligible_ids = [c.clause_id for c in clauses if len(c.text.strip()) >= 8]
    eligible_set = set(eligible_ids)

    facts = GlobalFacts()
    llm_suspects: list[str] = list(eligible_ids)
    if config.use_triage and clauses:
        try:
            triage_res, u_triage = await asyncio.wait_for(
                gateway.chat_json(build_triage_messages(clauses, contract_type), TriageResult),
                timeout=config.per_call_timeout,
            )
            total_usage = _sum_usage(total_usage, u_triage)
            facts = triage_res.facts
            llm_suspects = triage_res.suspect_clause_ids
        except Exception as exc:  # noqa: BLE001 - Triage 失败降级为全量条款审查
            logger.warning("Triage 粗筛失败，降级为全量条款检查: %s", exc)
            yield AuditEvent(
                "error",
                {"code": "triage_failed", "message": str(exc) or type(exc).__name__},
            )

    findings = run_rules(contract_type, facts, kb.registry) if config.use_rules else []
    rule_hit_set: set[str] = {
        cid for f in findings for cid in f.clause_ids if cid in eligible_set
    }
    llm_set: set[str] = {cid for cid in llm_suspects if cid in eligible_set}

    # 按文档出现顺序合并规则命中与 LLM 粗筛条款，规避遗漏并保持顺序确定性
    rule_ordered = [cid for cid in eligible_ids if cid in rule_hit_set]
    llm_extra = [cid for cid in eligible_ids if cid in llm_set and cid not in rule_hit_set]
    combined = rule_ordered + llm_extra

    suspect_ids = combined[: config.max_deep]
    skipped_suspect_ids = combined[config.max_deep :]

    yield AuditEvent(
        "triage",
        {
            "facts": facts.model_dump(),
            "suspect_clause_ids": suspect_ids,
            "rule_findings": [f.model_dump() for f in findings],
            "skipped_suspect_ids": skipped_suspect_ids,
        },
    )

    handled_set = set(suspect_ids) | set(skipped_suspect_ids)
    safe_ids = [c.clause_id for c in clauses if c.clause_id not in handled_set]
    yield AuditEvent("safe_clauses", {"clause_ids": safe_ids})

    # 批量法条检索
    actual_mode: RetrievalMode = "none" if config.retrieval == "none" else "bm25_enhanced_fallback"
    retrieved_map: dict[str, list[RetrievedChunk]] = {cid: [] for cid in suspect_ids}
    if suspect_ids and config.retrieval != "none":
        retriever = HybridRetriever(kb)
        queries = {cid: clause_map[cid].text for cid in suspect_ids}
        embed_fn = gateway.embed if config.retrieval == "hybrid" else None
        embed_model = gateway.embed_model if config.retrieval == "hybrid" else None
        retrieved_map, actual_mode = await retriever.retrieve_many(
            queries, contract_type, embed_fn, embed_model, top_k=5
        )

    # 并发条款精审
    counts = {"high": 0, "medium": 0, "low": 0, "safe": len(safe_ids)}
    if suspect_ids:
        sem = asyncio.Semaphore(config.concurrency)
        tasks = [
            asyncio.create_task(
                _audit_one(
                    clause=clause_map[cid],
                    contract_type=contract_type,
                    facts=facts,
                    retrieved=retrieved_map.get(cid, []),
                    clause_findings=[f for f in findings if cid in f.clause_ids],
                    retrieval_mode=actual_mode,
                    gateway=gateway,
                    kb=kb,
                    config=config,
                    sem=sem,
                )
            )
            for cid in suspect_ids
        ]
        for fut in asyncio.as_completed(tasks):
            ev, u = await fut
            total_usage = _sum_usage(total_usage, u)
            if ev.event == "clause_result":
                lvl = ev.data["risk_level"]
                counts[lvl] = counts.get(lvl, 0) + 1
            yield ev

    missing = _find_missing_clauses(normalized, contract_type, kb)
    yield AuditEvent("missing_clauses", {"items": [m.model_dump() for m in missing]})

    overall = "high" if counts["high"] > 0 else ("medium" if counts["medium"] > 0 else "low")
    total_ms = int((time.perf_counter() - t_start) * 1000)
    yield AuditEvent(
        "summary",
        {
            "overall_risk": overall,
            "counts": counts,
            "usage": total_usage.model_dump(),
            "latency_ms": total_ms,
        },
    )
    yield AuditEvent("done", {})
