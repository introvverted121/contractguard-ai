import json
from pathlib import Path

import pytest

from app.core.kb import load_kb
from app.core.llm import LLMOutputError
from app.core.orchestrator import AuditConfig, run_audit
from app.models import (
    CitationRef,
    ClauseAudit,
    ClauseAuditLLM,
    GlobalFacts,
    Negotiation,
    TriageResult,
)
from tests.fakes import FakeGateway

KB_DIR = Path(__file__).resolve().parents[1] / "knowledge"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "sample_events.json"

RENTAL_TEXT = """房屋租赁合同
甲方（出租人）：[甲方姓名]
乙方（承租人）：[乙方姓名]

第一条 房屋坐落于[地址_1]，租赁期限为一年。
第二条 乙方提前退租的，押金不予退还，且需另行支付三个月租金作为违约金。
第三条 租赁期间房屋一切维修费用均由乙方承担，包括自然损耗。
第四条 双方履行本合同应遵守国家法律法规，按时缴纳水电费。
"""

LABOR_TEXT = """劳动合同书
用人单位：[用人单位名称]
劳动者：[劳动者姓名]

第一条 合同期限为一年，自2027年7月1日起至2028年6月30日止。
第二条 工作地点为广州市，岗位为软件开发工程师。
第三条 劳动者月工资为10000元，每月10日发放。
第四条 试用期为6个月，试用期工资为7000元。
"""


@pytest.fixture(scope="module")
def kb():
    return load_kb(KB_DIR)


def _ok_negotiation() -> Negotiation:
    return Negotiation(
        polite="您好，建议参照法规微调本条款，双方更安心。",
        firm="该条款与现行法规不符，请按法定标准修改后再签署。",
        suggested_revision="双方按实际损失协商处理押金退还与违约责任。",
    )


def _make_rental_gw(*, embed_error=None, embed_model=None) -> FakeGateway:
    suspects = ["c002", "c003"]

    def triage_handler(_msgs):
        return TriageResult(
            facts=GlobalFacts(
                monthly_rent=3000,
                deposit_months=2,
                penalty_months_of_rent=3,
                deposit_forfeit_unconditional=True,
                fact_sources={
                    "deposit_forfeit_unconditional": ["c002"],
                    "penalty_months_of_rent": ["c002"],
                },
            ),
            suspect_clause_ids=suspects,
        )

    def audit_handler(msgs):
        prompt = msgs[-1]["content"]
        if "押金不予退还" in prompt:
            return ClauseAuditLLM(
                risk_level="high",
                title="无条件没收押金且违约金过高",
                analysis="不得无条件扣减押金，超过损失30%的违约金可请求调减。",
                evidence_quote="押金不予退还",
                citations=[
                    CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条"),
                    CitationRef(law_name="住房租赁条例", article_no="第十条"),
                ],
                risk_tags=["deposit", "penalty"],
                negotiation=_ok_negotiation(),
            )
        return ClauseAuditLLM(
            risk_level="medium",
            title="维修义务与自然损耗转嫁风险",
            analysis="自然损耗与非人为维修义务依法一般由出租人承担。",
            evidence_quote="包括自然损耗",
            citations=[CitationRef(law_name="中华人民共和国民法典", article_no="第七百一十二条")],
            risk_tags=["repair"],
            negotiation=_ok_negotiation(),
        )

    gw = FakeGateway(
        {TriageResult: triage_handler, ClauseAuditLLM: audit_handler},
        embed_error=embed_error,
        embed_model=embed_model,
    )
    gw.suspects = suspects  # type: ignore[attr-defined]
    return gw


async def test_event_order_and_types(kb):
    gw = _make_rental_gw()
    evs = [e async for e in run_audit(RENTAL_TEXT, "rental", gw, kb)]
    names = [e.event for e in evs]
    assert names[:4] == ["meta", "clauses", "triage", "safe_clauses"]
    assert names[-3:] == ["missing_clauses", "summary", "done"]
    for e in evs:
        if e.event == "clause_result":
            ClauseAudit.model_validate(e.data)


async def test_only_suspects_are_deep_audited(kb):
    gw = _make_rental_gw()
    _ = [e async for e in run_audit(RENTAL_TEXT, "rental", gw, kb)]
    assert gw.calls[ClauseAuditLLM] == len(gw.suspects)  # type: ignore[attr-defined]


async def test_rule_hit_forces_deep_audit_even_if_triage_misses(kb):
    def audit_handler(_msgs):
        return ClauseAuditLLM(
            risk_level="high",
            title="试用期与薪资违法",
            analysis="一年期劳动合同试用期不得超过二个月，且工资不得低于80%。",
            evidence_quote="试用期为6个月",
            citations=[CitationRef(law_name="中华人民共和国劳动合同法", article_no="第十九条")],
            risk_tags=["probation"],
            negotiation=_ok_negotiation(),
        )

    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(
                    contract_term_months=12,
                    probation_months=6,
                    fact_sources={"probation_months": ["c004"]},
                ),
                suspect_clause_ids=[],
            ),
            ClauseAuditLLM: audit_handler,
        }
    )
    evs = [e async for e in run_audit(LABOR_TEXT, "labor", gw, kb)]
    assert any(
        e.event == "clause_result" and e.data["clause_id"] == "c004" for e in evs
    )


async def test_one_clause_failure_is_isolated(kb):
    base_gw = _make_rental_gw()
    orig_audit = base_gw.handlers[ClauseAuditLLM]

    def fail_c002(msgs):
        if "押金不予退还" in msgs[-1]["content"]:
            raise LLMOutputError("bad json")
        return orig_audit(msgs)

    base_gw.handlers[ClauseAuditLLM] = fail_c002
    evs = [e async for e in run_audit(RENTAL_TEXT, "rental", base_gw, kb)]
    names = [e.event for e in evs]
    assert "error" in names
    assert names[-1] == "done"
    assert names.count("clause_result") >= 1


async def test_audit_completes_when_embedding_fails(kb):
    gw = _make_rental_gw(embed_error=TimeoutError(), embed_model="BAAI/bge-m3")
    evs = [e async for e in run_audit(RENTAL_TEXT, "rental", gw, kb)]
    assert evs[-1].event == "done"
    assert all(
        e.data["trace"]["retrieval_mode"] == "bm25_enhanced_fallback"
        for e in evs
        if e.event == "clause_result"
    )


async def test_verifier_retry_happens_once(kb):
    attempts = {"n": 0}

    def retry_audit(msgs):
        if "押金不予退还" in msgs[1]["content"]:
            attempts["n"] += 1
            if attempts["n"] == 1:
                return ClauseAuditLLM(
                    risk_level="high",
                    title="押金风险",
                    analysis="引用编造法条测试",
                    evidence_quote="押金不予退还",
                    citations=[CitationRef(law_name="民法典", article_no="第九百九十九条")],
                    risk_tags=["deposit"],
                    negotiation=_ok_negotiation(),
                )
            return ClauseAuditLLM(
                risk_level="high",
                title="押金风险",
                analysis="不得无条件没收押金",
                evidence_quote="押金不予退还",
                citations=[CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条")],
                risk_tags=["deposit"],
                negotiation=_ok_negotiation(),
            )
        return ClauseAuditLLM(
            risk_level="safe",
            title="常规条款",
            analysis="无异常",
            evidence_quote="自然损耗",
            citations=[],
            risk_tags=[],
            negotiation=None,
        )

    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(), suspect_clause_ids=["c002", "c003"]
            ),
            ClauseAuditLLM: retry_audit,
        }
    )
    evs = [e async for e in run_audit(RENTAL_TEXT, "rental", gw, kb)]
    r = next(e for e in evs if e.event == "clause_result" and e.data["clause_id"] == "c002")
    assert r.data["trace"]["verifier"]["retried"] is True
    assert r.data["citation_verified"] is True
    assert r.data["trace"]["raw_citations"][0]["article_no"] == "第九百九十九条"


async def test_max_deep_cap(kb):
    lines = ["第一条 本合同共有二十条条款，请注意核对。"] + [
        f"第{i}条 乙方如有违约须按合同规定承担违约责任并赔偿损失。" for i in range(2, 21)
    ]
    long_text = "\n".join(lines)
    all_ids = [f"c{i:03d}" for i in range(1, 21)]
    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(facts=GlobalFacts(), suspect_clause_ids=all_ids),
            ClauseAuditLLM: lambda _m: ClauseAuditLLM(
                risk_level="low",
                title="常规违约约定",
                analysis="建议明确违约情形",
                evidence_quote="违约责任",
                citations=[],
                risk_tags=[],
            ),
        }
    )
    evs = [e async for e in run_audit(long_text, "rental", gw, kb, AuditConfig(max_deep=12))]
    assert sum(e.event == "clause_result" for e in evs) == 12
    triage_ev = next(e for e in evs if e.event == "triage")
    assert len(triage_ev.data["skipped_suspect_ids"]) == 8


async def test_write_contract_fixture(kb):
    gw = _make_rental_gw()
    evs = [e async for e in run_audit(RENTAL_TEXT, "rental", gw, kb)]
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    FIXTURE.write_text(
        json.dumps([{"event": e.event, "data": e.data} for e in evs], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    assert FIXTURE.exists()
