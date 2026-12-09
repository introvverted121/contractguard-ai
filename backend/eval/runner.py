import asyncio
import json
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from app.core.kb import KnowledgeBase
from app.core.llm import LLMGateway
from app.core.orchestrator import AuditConfig, run_audit
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.models import CitationRef, RiskLevel, Usage
from eval.baselines import baseline_audit
from eval.metrics import HIGH_STATUTE_RULE_IDS, EvalMetrics, score
from eval.schema import CaseOutcome, EvalCase, map_anchor_to_clause

CONFIGS: dict[str, AuditConfig | None] = {
    "baseline": None,
    "v1_bm25": AuditConfig(retrieval="bm25", use_rules=False, use_verifier=False),
    "v2_full": AuditConfig(),
}

_RISK_ORDER: dict[RiskLevel, int] = {"safe": 0, "low": 1, "medium": 2, "high": 3}


def _collect_audit_outcome(case: EvalCase, events: list[Any], latency_ms: int) -> CaseOutcome:
    """从单次 run_audit 事件流提取评测所需的结构化指标与排错摘要。"""
    flagged: dict[str, RiskLevel] = {}
    citations_raw: list[CitationRef] = []
    citations_final: list[CitationRef] = []
    quotes_total = 0
    quotes_grounded = 0
    rule_ids: list[str] = []
    schema_failures = 0
    llm_calls = 0
    usage = Usage()
    triage_data: dict[str, Any] = {}
    clause_summaries: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    triage_failed = False

    for ev in events:
        if ev.event == "triage":
            triage_data = ev.data
            rule_ids = [f["rule_id"] for f in ev.data.get("rule_findings", [])]
        elif ev.event == "clause_result":
            d = ev.data
            llm_calls += 1
            trace = d.get("trace", {})
            verifier = trace.get("verifier", {})
            if verifier.get("retried"):
                llm_calls += 1
            lvl: RiskLevel = d["risk_level"]
            if lvl in ("medium", "high"):
                flagged[d["clause_id"]] = lvl
            raw_cites = [CitationRef.model_validate(c) for c in trace.get("raw_citations", [])]
            final_cites = [CitationRef.model_validate(c) for c in d.get("citations", [])]
            citations_raw.extend(raw_cites)
            citations_final.extend(final_cites)
            quotes_total += 1
            if d.get("quote_start") is not None:
                quotes_grounded += 1
            clause_summaries.append(
                {
                    "clause_id": d["clause_id"],
                    "risk_level": lvl,
                    "title": d.get("title", ""),
                    "citation_verified": d.get("citation_verified"),
                    "retried": verifier.get("retried", False),
                    "issues": [i.get("kind") for i in verifier.get("issues", [])],
                    "citations": [f"{c.law_name} {c.article_no}" for c in final_cites],
                    "raw_citations": [f"{c.law_name} {c.article_no}" for c in raw_cites],
                }
            )
        elif ev.event == "error":
            errors.append(ev.data)
            code = ev.data.get("code")
            if code == "triage_failed":
                triage_failed = True
                schema_failures += 1
                llm_calls += 1
            elif code == "clause_failed":
                schema_failures += 1
                llm_calls += 1
        elif ev.event == "summary":
            usage = Usage.model_validate(ev.data.get("usage", {}))
            latency_ms = int(ev.data.get("latency_ms", latency_ms))

    if not triage_failed and triage_data:
        llm_calls += 1

    return CaseOutcome(
        case_id=case.id,
        flagged=flagged,
        citations_raw=citations_raw,
        citations_final=citations_final,
        quotes_total=quotes_total,
        quotes_grounded=quotes_grounded,
        rule_ids=rule_ids,
        schema_failures=schema_failures,
        llm_calls=llm_calls,
        usage=usage,
        latency_ms=latency_ms,
        details={
            "triage_facts": triage_data.get("facts", {}),
            "suspect_clause_ids": triage_data.get("suspect_clause_ids", []),
            "skipped_suspect_ids": triage_data.get("skipped_suspect_ids", []),
            "clause_results": clause_summaries,
            "errors": errors,
        },
    )


async def _run_single_case(
    case: EvalCase,
    config_name: str,
    config: AuditConfig | None,
    gateway_factory: Callable[[str], LLMGateway],
    kb: KnowledgeBase,
    sem: asyncio.Semaphore,
) -> CaseOutcome:
    async with sem:
        gateway = gateway_factory(config_name)
        t0 = time.perf_counter()
        try:
            if config is None:
                return await baseline_audit(case, gateway)
            events = [
                ev
                async for ev in run_audit(case.text, case.contract_type, gateway, kb, config)
            ]
            latency_ms = int((time.perf_counter() - t0) * 1000)
            return _collect_audit_outcome(case, events, latency_ms)
        finally:
            await gateway.aclose()


def _serialize_raw_record(case: EvalCase, out: CaseOutcome) -> dict[str, Any]:
    """序列化单条用例原始评测记录（含 FN/FP 明细），供 Badcase 归因。"""
    clauses = split_clauses(normalize_text(case.text))
    expected_map = {
        map_anchor_to_clause(clauses, e.anchor): e for e in case.expected
    }
    extra_ids = {map_anchor_to_clause(clauses, ex) for ex in case.acceptable_extra}

    fn_list: list[dict[str, Any]] = []
    for cid, exp in expected_map.items():
        pred = out.flagged.get(cid)
        if pred is None or _RISK_ORDER[pred] < _RISK_ORDER[exp.min_level]:
            fn_list.append(
                {
                    "clause_id": cid,
                    "expected_min": exp.min_level,
                    "predicted": pred or "safe/missed",
                    "anchor": exp.anchor,
                    "note": exp.note,
                }
            )

    fp_list: list[dict[str, Any]] = [
        {"clause_id": cid, "predicted": lvl}
        for cid, lvl in out.flagged.items()
        if cid not in expected_map and cid not in extra_ids
    ]
    missing_rules = [rid for rid in case.expected_rule_ids if rid not in set(out.rule_ids)]
    false_high_rules = (
        [rid for rid in out.rule_ids if rid in HIGH_STATUTE_RULE_IDS]
        if not case.expected_rule_ids
        else []
    )

    return {
        "case_id": case.id,
        "category": case.category,
        "contract_type": case.contract_type,
        "flagged": out.flagged,
        "fn": fn_list,
        "fp": fp_list,
        "rule_ids": out.rule_ids,
        "missing_rules": missing_rules,
        "false_high_rules": false_high_rules,
        "citations_raw": [f"{c.law_name} {c.article_no}" for c in out.citations_raw],
        "citations_final": [f"{c.law_name} {c.article_no}" for c in out.citations_final],
        "quotes_total": out.quotes_total,
        "quotes_grounded": out.quotes_grounded,
        "schema_failures": out.schema_failures,
        "llm_calls": out.llm_calls,
        "usage": out.usage.model_dump(),
        "latency_ms": out.latency_ms,
        "details": out.details,
    }


async def run_eval_detailed(
    cases: list[EvalCase],
    gateway_factory: Callable[[str], LLMGateway],
    kb: KnowledgeBase,
    config_names: list[str],
    concurrency: int = 2,
    raw_dir: Path | None = None,
    chat_model: str = "",
) -> tuple[dict[str, EvalMetrics], dict[str, list[CaseOutcome]]]:
    """依次运行多组消融配置，返回汇总指标、逐用例结果并落盘 raw.jsonl。"""
    results: dict[str, EvalMetrics] = {}
    all_outcomes: dict[str, list[CaseOutcome]] = {}
    if raw_dir is not None:
        raw_dir.mkdir(parents=True, exist_ok=True)

    for cfg_name in config_names:
        if cfg_name not in CONFIGS:
            raise ValueError(f"未知评测配置: {cfg_name}，可选: {list(CONFIGS)}")
        cfg = CONFIGS[cfg_name]
        sem = asyncio.Semaphore(concurrency)
        tasks = [
            asyncio.create_task(
                _run_single_case(case, cfg_name, cfg, gateway_factory, kb, sem)
            )
            for case in cases
        ]
        outcomes = await asyncio.gather(*tasks)
        all_outcomes[cfg_name] = list(outcomes)
        results[cfg_name] = score(cases, list(outcomes), kb.registry, chat_model=chat_model)

        if raw_dir is not None:
            raw_path = raw_dir / f"{cfg_name}.raw.jsonl"
            lines = [
                json.dumps(_serialize_raw_record(case, out), ensure_ascii=False)
                for case, out in zip(cases, outcomes, strict=True)
            ]
            raw_path.write_text("\n".join(lines) + "\n", encoding="utf-8")

    return results, all_outcomes


async def run_eval(
    cases: list[EvalCase],
    gateway_factory: Callable[[str], LLMGateway],
    kb: KnowledgeBase,
    config_names: list[str],
    concurrency: int = 2,
) -> dict[str, EvalMetrics]:
    """执行指定消融配置的自动化评测并返回汇总指标映射。"""
    results, _ = await run_eval_detailed(cases, gateway_factory, kb, config_names, concurrency)
    return results
