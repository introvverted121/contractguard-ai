from collections import Counter
from pathlib import Path

import pytest

from app.core.kb import ArticleRegistry, load_kb
from app.core.splitter import split_clauses
from app.core.text import normalize_text
from app.models import CitationRef, Usage
from eval.metrics import ALL_KNOWN_RULE_IDS, CaseOutcome, score
from eval.schema import EvalCase, ExpectedRisk, load_cases, map_anchor_to_clause

BACKEND_DIR = Path(__file__).resolve().parents[1]
CASES_DIR = BACKEND_DIR / "eval" / "datasets" / "cases"
KB_DIR = BACKEND_DIR / "knowledge"


@pytest.fixture(scope="module")
def registry() -> ArticleRegistry:
    return load_kb(KB_DIR).registry


def _ref(law: str, art: str) -> CitationRef:
    return CitationRef(law_name=law, article_no=art)


def test_dataset_is_valid(registry: ArticleRegistry):
    cases = load_cases(CASES_DIR)
    assert len(cases) == 27
    assert Counter(c.category for c in cases) == {
        "rental_traps": 8,
        "labor_traps": 7,
        "internship_traps": 4,
        "adversarial_traps": 4,
        "clean_negatives": 4,
    }
    for c in cases:
        clauses = split_clauses(normalize_text(c.text))
        if c.id == "adversarial_03":
            assert len(clauses) >= 25
        expected_cids: list[str] = []
        for e in c.expected:
            cid = map_anchor_to_clause(clauses, e.anchor)
            assert cid not in expected_cids, f"{c.id} 存在重复定位条款 {cid}"
            expected_cids.append(cid)
            for chunk_id in e.expected_chunk_ids:
                assert registry.by_id(chunk_id) is not None, f"{c.id} 未知法条 {chunk_id}"
        for extra in c.acceptable_extra:
            map_anchor_to_clause(clauses, extra)
        for rid in c.expected_rule_ids:
            assert rid in ALL_KNOWN_RULE_IDS, f"{c.id} 未知规则 ID {rid}"


def test_score_basic(registry: ArticleRegistry):
    case = EvalCase(
        id="c_basic",
        category="rental_traps",
        contract_type="rental",
        title="基础打分",
        text=(
            "房屋租赁合同\n"
            "第一条 押金不予退还，且违约金三个月。\n"
            "第二条 自然损耗由租客承担维修。\n"
            "第三条 水电费由租客按表支付。\n"
            "第四条 本合同一式两份，最终解释权归甲方所有。"
        ),
        expected=[
            ExpectedRisk(anchor="押金不予退还", min_level="high"),
            ExpectedRisk(anchor="自然损耗由租客承担", min_level="medium"),
        ],
        acceptable_extra=["最终解释权归甲方所有"],
    )
    out = CaseOutcome(
        case_id="c_basic",
        flagged={"c001": "high", "c003": "medium", "c004": "medium"},
        quotes_total=3,
        quotes_grounded=3,
        llm_calls=4,
        usage=Usage(prompt_tokens=1000, completion_tokens=500),
        latency_ms=1200,
    )
    m = score([case], [out], registry)
    # c001 TP, c002 FN, c003 FP, c004 在 acceptable_extra 中不计 FP
    assert (m.recall, m.precision, m.f1) == (0.5, 0.5, 0.5)
    assert (m.tp, m.fp, m.fn) == (1, 1, 1)


def test_score_min_level_not_met_counts_fn(registry: ArticleRegistry):
    case = EvalCase(
        id="c_level",
        category="labor_traps",
        contract_type="labor",
        title="等级不足",
        text=(
            "劳动合同书\n甲方：测试公司\n"
            "第一条 本合同期限为一年。\n"
            "第二条 双方约定试用期为六个月。\n"
            "第三条 本合同一式两份签署生效。"
        ),
        expected=[ExpectedRisk(anchor="试用期为六个月", min_level="high")],
    )
    out = CaseOutcome(case_id="c_level", flagged={"c002": "medium"})
    m = score([case], [out], registry)
    assert m.tp == 0 and m.fn == 1 and m.fp == 0


def test_hallucination_counts_unknown_articles(registry: ArticleRegistry):
    case = EvalCase(
        id="c_hal",
        category="rental_traps",
        contract_type="rental",
        title="幻觉率",
        text="房屋租赁合同\n第一条 提前退租押金不退。\n第二条 正常租期一年。\n第三条 签字生效。",
        expected=[ExpectedRisk(anchor="提前退租押金不退", min_level="high")],
    )
    out = CaseOutcome(
        case_id="c_hal",
        flagged={"c001": "high"},
        citations_raw=[_ref("民法典", "第九百九十九条"), _ref("民法典", "第五百八十五条")],
        citations_final=[_ref("民法典", "第五百八十五条")],
    )
    m = score([case], [out], registry)
    assert m.citation_hallucination_raw == 0.5
    assert m.citation_hallucination_final == 0.0


def test_clean_fpr_and_rule_accuracy(registry: ArticleRegistry):
    clean1 = EvalCase(
        id="clean1",
        category="clean_negatives",
        contract_type="rental",
        title="合规1",
        text="第一条 本房屋租赁期限一年。\n第二条 押一付一按月缴纳租金。\n第三条 双方公平协商处理争议。\n第四条 本合同签字后正式生效。",
    )
    clean2 = EvalCase(
        id="clean2",
        category="clean_negatives",
        contract_type="labor",
        title="合规2",
        text="第一条 本劳动合同期限三年。\n第二条 依法试用期两个月整。\n第三条 依法为员工办理五险一金。\n第四条 本合同签字后正式生效。",
    )
    trap = EvalCase(
        id="trap1",
        category="labor_traps",
        contract_type="labor",
        title="陷阱1",
        text="第一条 双方约定试用期六个月。\n第二条 试用期工资按八折发放。\n第三条 本合同签字盖章后生效。",
        expected=[ExpectedRisk(anchor="试用期六个月", min_level="high")],
        expected_rule_ids=["probation_too_long", "probation_salary_too_low"],
    )
    outcomes = [
        CaseOutcome(case_id="clean1", flagged={"c002": "medium"}, quotes_total=1, quotes_grounded=1),
        # clean2 无期望规则却误触 high statute 规则，计入 rule_tool_accuracy 失败
        CaseOutcome(case_id="clean2", flagged={}, rule_ids=["probation_too_long"]),
        CaseOutcome(
            case_id="trap1",
            flagged={"c001": "high"},
            rule_ids=["probation_too_long"],
            quotes_total=1,
            quotes_grounded=0,
            schema_failures=1,
            llm_calls=4,
        ),
    ]
    m = score([clean1, clean2, trap], outcomes, registry)
    # clean1 (4 clauses, 1 flagged) + clean2 (4 clauses, 0 flagged) => 1/8 = 0.125
    assert m.clean_fpr == 0.125
    assert m.clean_doc_fpr == 0.5
    # clean1: 1/1; clean2: 0/1; trap1: 1/2 => 总 2/4 = 0.5
    assert m.rule_tool_accuracy == 0.5
    assert m.quote_grounding_rate == 0.5
    assert m.schema_valid_rate == 0.75
