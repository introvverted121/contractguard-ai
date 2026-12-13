import asyncio
import logging
import time
import uuid
from collections.abc import AsyncIterator

from app.core.kb import KnowledgeBase
from app.core.llm import LLMGateway, LLMOutputError, _add_usage
from app.core.orchestrator import AuditEvent
from app.core.prompts import build_compare_audit_messages, build_triage_messages
from app.core.retriever import HybridRetriever
from app.core.rule_tools import run_rules
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.core.verifier import allowed_keys, feedback_message, finalize, verify
from app.models import (
    Clause,
    ClauseAuditLLM,
    ClauseChangeInput,
    ClauseTrace,
    CompareAuditRequest,
    CompareClauseLLM,
    CompareClauseResult,
    CompareVerdict,
    ContractType,
    GlobalFacts,
    RetrievalMode,
    RetrievedChunk,
    RuleFinding,
    TriageResult,
    Usage,
    VerifierIssue,
)

logger = logging.getLogger(__name__)
_PRIORITY_ORDER = {"modified": 0, "added": 1, "removed": 2}
_STATUTORY_BASES = {"statute", "judicial_interpretation"}


def _compact_norm(text: str) -> str:
    return "".join(normalize_text(text).split())


def _map_v2_clauses_to_changes(v2_clauses: list[Clause], changes: list[ClauseChangeInput]) -> dict[str, str]:
    """将 V2 全文切分出的 c00x 映射到变更项 change_id（支持直接匹配与子串归属）。"""
    mapping: dict[str, str] = {}
    active = [(c.change_id, _compact_norm(c.v2_text)) for c in changes if c.change_type != "removed" and c.v2_text.strip()]
    for clause in v2_clauses:
        cn = _compact_norm(clause.text)
        if not cn:
            continue
        for cid, chn in active:
            if cn == chn or (len(cn) >= 12 and cn in chn) or (len(chn) >= 12 and chn in cn):
                mapping[clause.clause_id] = cid
                break
    return mapping


def _bind_findings_to_changes(
    findings: list[RuleFinding],
    facts: GlobalFacts,
    clause_to_change: dict[str, str],
    changes: list[ClauseChangeInput],
) -> tuple[dict[str, list[RuleFinding]], list[RuleFinding]]:
    """把 V2 规则命中绑定至直接/跨条款诱发的变更项，剩余存量规则归入全局警示列表。"""
    bound: dict[str, list[RuleFinding]] = {c.change_id: [] for c in changes}
    unbound: list[RuleFinding] = []
    removed_comp = [c.change_id for c in changes if c.change_type == "removed" and ("补偿" in c.v1_text or "竞业" in c.v1_text)]

    for f in findings:
        matched: list[str] = []
        for cid in f.clause_ids:
            ch_id = clause_to_change.get(cid)
            if ch_id and ch_id not in matched:
                matched.append(ch_id)
        for key in f.inputs:
            for src_cid in facts.fact_sources.get(key, []):
                ch_id = clause_to_change.get(src_cid)
                if ch_id and ch_id not in matched:
                    matched.append(ch_id)
        if not matched and f.rule_id == "non_compete_no_compensation" and removed_comp:
            matched.extend(removed_comp)

        if matched:
            for ch_id in matched:
                bound[ch_id].append(f)
        else:
            unbound.append(f)
    return bound, unbound


def _statutory_conflict_severity(findings: list[RuleFinding]) -> str | None:
    if any(f.severity == "high" and f.basis in _STATUTORY_BASES for f in findings):
        return "high"
    if any(f.severity == "medium" and f.basis in _STATUTORY_BASES for f in findings):
        return "medium"
    return None


def _to_audit_llm(out: CompareClauseLLM) -> ClauseAuditLLM:
    return ClauseAuditLLM(
        risk_level=out.risk_level, title=out.title, analysis=out.analysis,
        evidence_quote=out.evidence_quote, citations=out.citations,
        risk_tags=out.risk_tags, negotiation=out.negotiation,
    )


def _collect_compare_issues(
    cand: CompareClauseLLM,
    change: ClauseChangeInput,
    target_clause: Clause,
    allowed: set[str],
    change_findings: list[RuleFinding],
    kb: KnowledgeBase,
) -> list[VerifierIssue]:
    issues = verify(_to_audit_llm(cand), target_clause, allowed, change_findings, kb.registry)
    if change.change_type != "removed":
        req_sev = _statutory_conflict_severity(change_findings)
        if req_sev and cand.verdict in ("risk_resolved", "neutral"):
            issues.append(VerifierIssue(kind="rule_conflict", detail="V2 仍触发法定红线规则，严禁判为 risk_resolved 或 neutral"))
        elif req_sev == "medium" and cand.risk_level in ("safe", "low"):
            issues.append(VerifierIssue(kind="rule_conflict", detail="触发法定中危规则，risk_level 不得低于 medium"))
    return issues


async def _audit_one_change(
    change: ClauseChangeInput,
    target_clause: Clause,
    contract_type: ContractType,
    facts: GlobalFacts,
    retrieved: list[RetrievedChunk],
    change_findings: list[RuleFinding],
    retrieval_mode: RetrievalMode,
    gateway: LLMGateway,
    kb: KnowledgeBase,
    sem: asyncio.Semaphore,
    per_call_timeout: float = 60.0,
) -> tuple[AuditEvent, Usage]:
    """对单条变更条款执行并发防暗坑精审、跨条款规则防洗白与引用校验。"""
    t0 = time.perf_counter()
    usage = Usage()
    async with sem:
        try:
            msgs = build_compare_audit_messages(change, contract_type, facts, retrieved, change_findings)
            out, u1 = await asyncio.wait_for(gateway.chat_json(msgs, CompareClauseLLM), timeout=per_call_timeout)
            usage = _add_usage(usage, u1)
            raw_citations = list(out.citations)
            allowed = allowed_keys(retrieved, change_findings, kb.registry)
            retried = False

            issues = _collect_compare_issues(out, change, target_clause, allowed, change_findings, kb)
            if issues:
                retried = True
                retry_msgs = [
                    *msgs,
                    {"role": "assistant", "content": out.model_dump_json()},
                    {"role": "user", "content": feedback_message(issues, allowed, kb.registry)},
                ]
                try:
                    out2, u2 = await asyncio.wait_for(gateway.chat_json(retry_msgs, CompareClauseLLM), timeout=per_call_timeout)
                    usage = _add_usage(usage, u2)
                    out = out2
                    issues = _collect_compare_issues(out, change, target_clause, allowed, change_findings, kb)
                except (TimeoutError, LLMOutputError) as exc:
                    logger.warning("对比项 %s 重试失败，执行兜底剥离: %s", change.change_id, exc)

            fields, rep = finalize(
                _to_audit_llm(out), target_clause, issues, allowed, change_findings,
                kb.registry, retried=retried, enforce_whitelist=True,
            )

            verdict: CompareVerdict = out.verdict
            if change.change_type != "removed":
                req_sev = _statutory_conflict_severity(change_findings)
                if req_sev == "medium" and fields["risk_level"] in ("safe", "low"):
                    fields["risk_level"] = "medium"
                    rep = rep.model_copy(update={"level_upgraded": True})
                if req_sev and verdict in ("risk_resolved", "neutral"):
                    verdict = "risk_persists" if change.change_type == "modified" else "new_trap"
                    rep = rep.model_copy(update={"level_upgraded": True})

            if verdict in ("risk_resolved", "neutral") or fields["risk_level"] in ("low", "safe"):
                fields["negotiation"] = None

            trace = ClauseTrace(
                retrieval_mode=retrieval_mode, retrieved=retrieved, rule_findings=change_findings,
                verifier=rep, raw_citations=raw_citations, latency_ms=int((time.perf_counter() - t0) * 1000), usage=usage,
            )
            res = CompareClauseResult(
                change_id=change.change_id, change_type=change.change_type, verdict=verdict,
                change_summary=out.change_summary, trace=trace, **fields,
            )
            return AuditEvent("change_result", res.model_dump()), usage
        except Exception as exc:  # noqa: BLE001 - 单条对比失败隔离，禁止中断其他变更条款
            logger.warning("对比项 %s 复审失败: %s", change.change_id, exc)
            return AuditEvent("error", {"code": "change_failed", "change_id": change.change_id, "message": str(exc) or type(exc).__name__}), usage


async def run_compare_audit(
    req: CompareAuditRequest,
    gateway: LLMGateway,
    kb: KnowledgeBase,
    *,
    max_deep: int = 12,
    concurrency: int = 5,
    per_call_timeout: float = 60.0,
) -> AsyncIterator[AuditEvent]:
    """执行 V1 vs V2 合同修订增量防暗坑复审并流式推送 SSE/WS 事件。"""
    t_start = time.perf_counter()
    total_usage = Usage()
    request_id = uuid.uuid4().hex[:12]

    normalized_v2 = normalize_text(req.v2_text)
    v2_clauses = split_clauses(normalized_v2)

    valid_changes = [c for c in req.changes if (c.v1_text.strip() if c.change_type == "removed" else c.v2_text.strip())]
    ordered = sorted(valid_changes, key=lambda c: _PRIORITY_ORDER[c.change_type])
    audited_changes = ordered[:max_deep]
    skipped_ids = [c.change_id for c in ordered[max_deep:]]

    has_embed = gateway.embed_model is not None and gateway.embed_model in kb.vectors
    expected_mode: RetrievalMode = "hybrid" if has_embed else "bm25_enhanced_fallback"

    yield AuditEvent("meta", {
        "request_id": request_id, "contract_type": req.contract_type,
        "retrieval_mode": expected_mode, "chat_model": gateway.chat_model,
        "changed_count": len(audited_changes), "unchanged_count": req.unchanged_count,
    })

    facts = GlobalFacts()
    if v2_clauses:
        try:
            triage_res, u_triage = await asyncio.wait_for(
                gateway.chat_json(build_triage_messages(v2_clauses, req.contract_type), TriageResult),
                timeout=per_call_timeout,
            )
            total_usage = _add_usage(total_usage, u_triage)
            facts = triage_res.facts
        except Exception as exc:  # noqa: BLE001 - 全局要素抽取失败降级为空 facts 继续并发精审
            logger.warning("对比全局要素抽取失败，降级继续: %s", exc)
            yield AuditEvent("error", {"code": "triage_failed", "message": str(exc) or type(exc).__name__})

    findings = run_rules(req.contract_type, facts, kb.registry)
    clause_to_change = _map_v2_clauses_to_changes(v2_clauses, audited_changes)
    bound_findings, unbound_findings = _bind_findings_to_changes(findings, facts, clause_to_change, audited_changes)

    yield AuditEvent("compare_triage", {
        "facts": facts.model_dump(),
        "rule_findings": [f.model_dump() for f in findings],
        "unbound_rule_findings": [f.model_dump() for f in unbound_findings],
        "audited_change_ids": [c.change_id for c in audited_changes],
        "skipped_change_ids": skipped_ids,
    })

    actual_mode: RetrievalMode = "bm25_enhanced_fallback"
    retrieved_map: dict[str, list[RetrievedChunk]] = {c.change_id: [] for c in audited_changes}
    target_clauses: dict[str, Clause] = {}
    for idx, ch in enumerate(audited_changes):
        norm_txt = normalize_text(ch.v1_text if ch.change_type == "removed" else ch.v2_text)
        target_clauses[ch.change_id] = Clause(clause_id=ch.change_id, index=idx, text=norm_txt, start=0, end=len(norm_txt))

    if audited_changes:
        retriever = HybridRetriever(kb)
        queries = {cid: target_clauses[cid].text for cid in target_clauses}
        retrieved_map, actual_mode = await retriever.retrieve_many(
            queries, req.contract_type, gateway.embed, gateway.embed_model, top_k=5
        )

    verdict_counts = {"new_trap": 0, "risk_persists": 0, "risk_resolved": 0, "neutral": 0}
    risk_counts = {"high": 0, "medium": 0, "low": 0, "safe": req.unchanged_count}
    if audited_changes:
        sem = asyncio.Semaphore(concurrency)
        tasks = [
            asyncio.create_task(_audit_one_change(
                change=ch, target_clause=target_clauses[ch.change_id], contract_type=req.contract_type,
                facts=facts, retrieved=retrieved_map.get(ch.change_id, []),
                change_findings=bound_findings.get(ch.change_id, []), retrieval_mode=actual_mode,
                gateway=gateway, kb=kb, sem=sem, per_call_timeout=per_call_timeout,
            ))
            for ch in audited_changes
        ]
        for fut in asyncio.as_completed(tasks):
            ev, u = await fut
            total_usage = _add_usage(total_usage, u)
            if ev.event == "change_result":
                verdict_counts[ev.data["verdict"]] = verdict_counts.get(ev.data["verdict"], 0) + 1
                risk_counts[ev.data["risk_level"]] = risk_counts.get(ev.data["risk_level"], 0) + 1
            yield ev

    if verdict_counts["new_trap"] > 0:
        overall_verdict: CompareVerdict = "new_trap"
    elif verdict_counts["risk_persists"] > 0:
        overall_verdict = "risk_persists"
    elif verdict_counts["risk_resolved"] > 0:
        overall_verdict = "risk_resolved"
    else:
        overall_verdict = "neutral"

    total_items = len(audited_changes) + req.unchanged_count
    saved_pct = round((req.unchanged_count / total_items) * 100) if total_items > 0 else 0
    yield AuditEvent("compare_summary", {
        "overall_verdict": overall_verdict,
        "verdict_counts": verdict_counts,
        "risk_counts": risk_counts,
        "changed_count": len(audited_changes),
        "unchanged_count": req.unchanged_count,
        "estimated_saved_pct": saved_pct,
        "usage": total_usage.model_dump(),
        "latency_ms": int((time.perf_counter() - t_start) * 1000),
    })
    yield AuditEvent("done", {})