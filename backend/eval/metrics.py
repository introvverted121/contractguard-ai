from pydantic import BaseModel

from app.core.kb import ArticleRegistry
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.models import RiskLevel
from eval.schema import CaseOutcome, EvalCase, map_anchor_to_clause

# 属于法定/司法解释级高风险红线的规则 ID，用于无期望规则用例的误触判定
HIGH_STATUTE_RULE_IDS: frozenset[str] = frozenset(
    {
        "probation_not_allowed",
        "probation_too_long",
        "probation_salary_too_low",
        "illegal_worker_penalty",
        "training_penalty_exceeds_cost",
        "withhold_documents_or_deposit",
        "non_compete_too_long",
        "deposit_forfeit_unconditional",
        "injury_exemption_void",
        "internship_graduated_disguised_labor",
        "internship_documents_or_deposit",
    }
)

ALL_KNOWN_RULE_IDS: frozenset[str] = HIGH_STATUTE_RULE_IDS | frozenset(
    {
        "non_compete_no_compensation",
        "rental_penalty_high",
        "deposit_unusually_high",
        "internship_fulltime_warning",
        "internship_penalty_on_student",
        "internship_withhold_stipend",
    }
)

_RISK_ORDER: dict[RiskLevel, int] = {"safe": 0, "low": 1, "medium": 2, "high": 3}

# 各模型每百万 Token 单价（人民币元：(prompt_per_1M, completion_per_1M)）
_MODEL_PRICE_PER_1M: dict[str, tuple[float, float]] = {
    "Qwen/Qwen2.5-72B-Instruct": (4.13, 4.13),
    "qwen-plus": (0.8, 2.0),
    "deepseek-chat": (2.0, 8.0),
}
_DEFAULT_PRICE_PER_1M: tuple[float, float] = (4.13, 4.13)


class EvalMetrics(BaseModel):
    """自动化评测聚合指标。"""

    recall: float
    precision: float
    f1: float
    clean_fpr: float
    clean_doc_fpr: float
    citation_hallucination_raw: float
    citation_hallucination_final: float
    quote_grounding_rate: float
    rule_tool_accuracy: float
    schema_valid_rate: float
    avg_tokens: float
    avg_latency_ms: float
    est_cost_cny: float
    tp: int = 0
    fp: int = 0
    fn: int = 0


def _safe_div(num: float, den: float, default: float = 0.0) -> float:
    return round(num / den, 4) if den > 0 else default


def _estimate_cost(prompt_tokens: int, completion_tokens: int, chat_model: str) -> float:
    in_price, out_price = _MODEL_PRICE_PER_1M.get(chat_model, _DEFAULT_PRICE_PER_1M)
    cost = (prompt_tokens * in_price + completion_tokens * out_price) / 1_000_000
    return round(cost, 4)


def score(
    cases: list[EvalCase],
    outcomes: list[CaseOutcome],
    registry: ArticleRegistry,
    *,
    chat_model: str = "",
) -> EvalMetrics:
    """根据标准标注集与各用例执行结果计算全部评测指标。"""
    outcome_map = {o.case_id: o for o in outcomes}

    tp = fp = fn = 0
    clean_total_clauses = clean_flagged_clauses = 0
    clean_docs = clean_flagged_docs = 0
    raw_cites = raw_unknown = 0
    final_cites = final_unknown = 0
    quotes_total = quotes_grounded = 0
    rule_total = rule_passed = 0
    llm_calls_total = schema_failures_total = 0
    prompt_tokens_total = completion_tokens_total = latency_total = 0

    for case in cases:
        out = outcome_map.get(case.id)
        if out is None:
            raise ValueError(f"缺少用例执行结果: {case.id}")

        clauses = split_clauses(normalize_text(case.text))
        expected_map = {
            map_anchor_to_clause(clauses, e.anchor): e.min_level for e in case.expected
        }
        extra_ids = {map_anchor_to_clause(clauses, ex) for ex in case.acceptable_extra}

        flagged = {
            cid: lvl for cid, lvl in out.flagged.items() if lvl in ("medium", "high")
        }

        for cid, min_level in expected_map.items():
            pred = flagged.get(cid)
            if pred is not None and _RISK_ORDER[pred] >= _RISK_ORDER[min_level]:
                tp += 1
            else:
                fn += 1

        for cid in flagged:
            if cid not in expected_map and cid not in extra_ids:
                fp += 1

        if case.category == "clean_negatives":
            clean_docs += 1
            clean_total_clauses += len(clauses)
            clean_flagged_clauses += len(flagged)
            if flagged:
                clean_flagged_docs += 1

        raw_cites += len(out.citations_raw)
        raw_unknown += sum(1 for ref in out.citations_raw if registry.resolve(ref) is None)
        final_cites += len(out.citations_final)
        final_unknown += sum(1 for ref in out.citations_final if registry.resolve(ref) is None)

        quotes_total += out.quotes_total
        quotes_grounded += out.quotes_grounded

        if case.expected_rule_ids:
            rule_total += len(case.expected_rule_ids)
            hit_set = set(out.rule_ids)
            rule_passed += sum(1 for rid in case.expected_rule_ids if rid in hit_set)
        else:
            rule_total += 1
            if not any(rid in HIGH_STATUTE_RULE_IDS for rid in out.rule_ids):
                rule_passed += 1

        llm_calls_total += out.llm_calls
        schema_failures_total += out.schema_failures
        prompt_tokens_total += out.usage.prompt_tokens
        completion_tokens_total += out.usage.completion_tokens
        latency_total += out.latency_ms

    recall = _safe_div(tp, tp + fn)
    precision = _safe_div(tp, tp + fp)
    f1 = _safe_div(2 * precision * recall, precision + recall)
    n_cases = max(len(cases), 1)
    avg_prompt = prompt_tokens_total / n_cases
    avg_comp = completion_tokens_total / n_cases

    return EvalMetrics(
        recall=recall,
        precision=precision,
        f1=f1,
        clean_fpr=_safe_div(clean_flagged_clauses, clean_total_clauses),
        clean_doc_fpr=_safe_div(clean_flagged_docs, clean_docs),
        citation_hallucination_raw=_safe_div(raw_unknown, raw_cites),
        citation_hallucination_final=_safe_div(final_unknown, final_cites),
        quote_grounding_rate=_safe_div(quotes_grounded, quotes_total, default=1.0),
        rule_tool_accuracy=_safe_div(rule_passed, rule_total, default=1.0),
        schema_valid_rate=_safe_div(
            max(llm_calls_total - schema_failures_total, 0),
            llm_calls_total,
            default=1.0,
        ),
        avg_tokens=round((prompt_tokens_total + completion_tokens_total) / n_cases, 1),
        avg_latency_ms=round(latency_total / n_cases, 1),
        est_cost_cny=_estimate_cost(int(avg_prompt), int(avg_comp), chat_model),
        tp=tp,
        fp=fp,
        fn=fn,
    )
