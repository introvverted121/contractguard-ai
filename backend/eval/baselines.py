import asyncio
import time
from typing import Literal

from pydantic import BaseModel, Field

from app.core.llm import LLMGateway, LLMOutputError
from app.core.prompts import build_baseline_messages
from app.core.splitter import split_clauses
from app.core.text import find_quote_span, normalize_text
from app.models import CitationRef, RiskLevel, Usage
from eval.schema import CaseOutcome, EvalCase

_RISK_ORDER: dict[RiskLevel, int] = {"safe": 0, "low": 1, "medium": 2, "high": 3}


class BaselineItem(BaseModel):
    evidence_quote: str
    risk_level: Literal["high", "medium", "low"]
    citations: list[CitationRef] = Field(default_factory=list)


class BaselineOutput(BaseModel):
    items: list[BaselineItem] = Field(default_factory=list)


async def baseline_audit(
    case: EvalCase,
    gateway: LLMGateway,
    *,
    timeout: float = 90.0,
) -> CaseOutcome:
    """纯 Prompt 基线：整份合同单次调用输出风险项并按原文摘录反查条款 ID。"""
    t0 = time.perf_counter()
    clauses = split_clauses(normalize_text(case.text))
    flagged: dict[str, RiskLevel] = {}
    citations_raw: list[CitationRef] = []
    quotes_total = 0
    quotes_grounded = 0
    schema_failures = 0
    usage = Usage()
    error_msg: str | None = None
    items_dump: list[dict] = []

    try:
        out, usage = await asyncio.wait_for(
            gateway.chat_json(build_baseline_messages(case.text, case.contract_type), BaselineOutput),
            timeout=timeout,
        )
        items_dump = [it.model_dump() for it in out.items]
        unmatched_idx = 0
        for item in out.items:
            quotes_total += 1
            citations_raw.extend(item.citations)
            matched_cid: str | None = None
            for clause in clauses:
                if find_quote_span(clause.text, item.evidence_quote) is not None:
                    matched_cid = clause.clause_id
                    break
            if matched_cid is not None:
                quotes_grounded += 1
                if item.risk_level in ("medium", "high"):
                    prev = flagged.get(matched_cid)
                    if prev is None or _RISK_ORDER[item.risk_level] > _RISK_ORDER[prev]:
                        flagged[matched_cid] = item.risk_level
            else:
                if item.risk_level in ("medium", "high"):
                    unmatched_idx += 1
                    flagged[f"__unmatched_{unmatched_idx}__"] = item.risk_level
    except (LLMOutputError, TimeoutError, Exception) as exc:  # noqa: BLE001
        schema_failures = 1
        error_msg = str(exc) or type(exc).__name__

    latency_ms = int((time.perf_counter() - t0) * 1000)
    return CaseOutcome(
        case_id=case.id,
        flagged=flagged,
        citations_raw=citations_raw,
        citations_final=list(citations_raw),
        quotes_total=quotes_total,
        quotes_grounded=quotes_grounded,
        rule_ids=[],
        schema_failures=schema_failures,
        llm_calls=1,
        usage=usage,
        latency_ms=latency_ms,
        details={
            "items": items_dump,
            "error": error_msg,
        },
    )
