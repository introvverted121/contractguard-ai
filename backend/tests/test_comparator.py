from pathlib import Path

from fastapi.testclient import TestClient

from app.api.deps import get_gateway
from app.core.comparator import run_compare_audit
from app.core.kb import load_kb
from app.main import create_app
from app.models import (
    CitationRef,
    ClauseChangeInput,
    CompareAuditRequest,
    CompareClauseLLM,
    GlobalFacts,
    Negotiation,
    TriageResult,
)
from tests.fakes import FakeGateway

KB = load_kb(Path(__file__).resolve().parents[1] / "knowledge")


async def test_compare_audit_flow_and_cross_clause_binding():
    """验证修改合同期限诱发未改动试用期超限时，能跨条款归因至变动项并阻止 Verifier 洗白。"""
    v2_text = (
        "劳动合同\n甲方：[用人单位名称]\n乙方：[劳动者姓名]\n\n"
        "第一条 本合同期限由三年变更为一年，自2027年7月1日起至2028年6月30日止。\n"
        "第二条 双方约定试用期为六个月，试用期月薪为8000元。\n"
        "第三条 乙方工作地点位于北京市海淀区。\n"
    )
    req = CompareAuditRequest(
        contract_type="labor",
        v2_text=v2_text,
        changes=[
            ClauseChangeInput(
                change_id="chg_term",
                change_type="modified",
                v1_text="第一条 本合同期限为三年。",
                v2_text="第一条 本合同期限由三年变更为一年，自2027年7月1日起至2028年6月30日止。",
            )
        ],
        unchanged_count=2,
    )

    neg = Negotiation(
        polite="您好，一年期合同试用期依法不得超过两个月，麻烦同步调减。",
        firm="根据劳动合同法第十九条，一年期合同约定六个月试用期违法，请调整。",
        suggested_revision="第一条 本合同期限为一年；第二条 试用期为二个月。",
    )
    attempts = {"count": 0}

    def compare_handler(_msgs):
        attempts["count"] += 1
        # 首次故意误判为 risk_resolved 且引用无效法条，触发 Verifier 定向重试
        if attempts["count"] == 1:
            return CompareClauseLLM(
                verdict="risk_resolved",
                risk_level="safe",
                title="合同期限缩短",
                change_summary="期限缩短为一年",
                analysis="看似合理",
                evidence_quote="本合同期限由三年变更为一年",
                citations=[CitationRef(law_name="劳动合同法", article_no="第九百九十九条")],
                risk_tags=["term"],
                negotiation=None,
            )
        # 重试后仍返回 risk_resolved，验证兜底强行纠正为 risk_persists + high
        return CompareClauseLLM(
            verdict="risk_resolved",
            risk_level="low",
            title="合同期限缩短引发试用期超限",
            change_summary="期限缩至一年但试用期仍六个月",
            analysis="一年期合同试用期不得超过二个月",
            evidence_quote="本合同期限由三年变更为一年",
            citations=[CitationRef(law_name="中华人民共和国劳动合同法", article_no="第十九条")],
            risk_tags=["probation"],
            negotiation=neg,
        )

    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(
                    contract_term_months=12,
                    probation_months=6,
                    fact_sources={"contract_term_months": ["c001"], "probation_months": ["c002"]},
                ),
                suspect_clause_ids=["c001", "c002"],
            ),
            CompareClauseLLM: compare_handler,
        }
    )

    events = [ev async for ev in run_compare_audit(req, gw, KB)]
    names = [e.event for e in events]
    assert names[0] == "meta"
    assert "compare_triage" in names
    assert "change_result" in names
    assert "compare_summary" in names
    assert names[-1] == "done"

    triage_ev = next(e.data for e in events if e.event == "compare_triage")
    assert triage_ev["audited_change_ids"] == ["chg_term"]
    assert triage_ev["unbound_rule_findings"] == []

    res_ev = next(e.data for e in events if e.event == "change_result")
    assert attempts["count"] == 2
    assert res_ev["trace"]["verifier"]["retried"] is True
    assert res_ev["trace"]["verifier"]["level_upgraded"] is True
    assert res_ev["verdict"] == "risk_persists"
    assert res_ev["risk_level"] == "high"
    assert any(c["article_no"] == "第十九条" for c in res_ev["citations"])

    summary_ev = next(e.data for e in events if e.event == "compare_summary")
    assert summary_ev["overall_verdict"] == "risk_persists"
    assert summary_ev["estimated_saved_pct"] == 67


async def test_compare_unbound_rule_and_max_deep_truncation():
    """验证与变动无关的存量违法进入 unbound_rule_findings，且超过 12 条变动会截断到 skipped_change_ids。"""
    v2_text = (
        "房屋租赁合同\n甲方：[甲方姓名]\n乙方：[乙方姓名]\n\n"
        "第一条 甲方有权无条件没收全部押金，不予退还。\n"
        + "\n".join(f"第{i}条 双方另行约定补充事项第{i}款。" for i in range(2, 16))
    )
    changes = [
        ClauseChangeInput(
            change_id=f"chg_{i:02d}",
            change_type="modified",
            v1_text=f"第{i}条 原补充事项第{i}款。",
            v2_text=f"第{i}条 双方另行约定补充事项第{i}款。",
        )
        for i in range(2, 16)
    ]
    req = CompareAuditRequest(
        contract_type="rental",
        v2_text=v2_text,
        changes=changes,
        unchanged_count=1,
    )
    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(
                    deposit_forfeit_unconditional=True,
                    fact_sources={"deposit_forfeit_unconditional": ["c001"]},
                ),
                suspect_clause_ids=["c001"],
            ),
            CompareClauseLLM: lambda _m: CompareClauseLLM(
                verdict="neutral",
                risk_level="safe",
                title="中性微调",
                change_summary="措辞调整",
                analysis="无新增风险",
                evidence_quote="双方另行约定补充事项",
                citations=[],
                risk_tags=[],
                negotiation=None,
            ),
        }
    )

    events = [ev async for ev in run_compare_audit(req, gw, KB)]
    triage_ev = next(e.data for e in events if e.event == "compare_triage")
    assert len(triage_ev["audited_change_ids"]) == 12
    assert len(triage_ev["skipped_change_ids"]) == 2
    assert len(triage_ev["unbound_rule_findings"]) >= 1


async def test_compare_internship_isolation_and_error_quarantine():
    """验证实习协议对比时即使单条异常也不中断流，且 prompt 含实习禁令。"""
    captured_prompts: list[str] = []

    def handler(msgs):
        captured_prompts.append(msgs[0]["content"])
        if len(captured_prompts) == 1:
            raise RuntimeError("模拟单条超时")
        return CompareClauseLLM(
            verdict="new_trap",
            risk_level="high",
            title="新增离职扣发补贴暗坑",
            change_summary="新增克扣已出勤补贴",
            analysis="不得克扣已完成工作的实习报酬",
            evidence_quote="离职未满三个月扣发全部补贴",
            citations=[CitationRef(law_name="职业学校学生实习管理规定", article_no="第十二条")],
            risk_tags=["stipend"],
            negotiation=None,
        )

    req = CompareAuditRequest(
        contract_type="internship",
        v2_text="实习协议\n第一条 实习补贴每日200元。\n第二条 乙方离职未满三个月扣发全部补贴。",
        changes=[
            ClauseChangeInput(
                change_id="chg_1",
                change_type="added",
                v2_text="第一条 实习补贴每日200元。",
            ),
            ClauseChangeInput(
                change_id="chg_2",
                change_type="added",
                v2_text="第二条 乙方离职未满三个月扣发全部补贴。",
            ),
        ],
        unchanged_count=3,
    )
    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(facts=GlobalFacts()),
            CompareClauseLLM: handler,
        }
    )

    events = [ev async for ev in run_compare_audit(req, gw, KB)]
    assert any("严禁援引《中华人民共和国劳动合同法》第十九条或第二十条" in p for p in captured_prompts)
    assert any(e.event == "error" and e.data.get("change_id") == "chg_1" for e in events)
    assert any(e.event == "change_result" and e.data["change_id"] == "chg_2" for e in events)
    assert events[-1].event == "done"


def test_compare_audit_route_http_contract():
    # 未覆盖依赖时，缺 BYOK 头返回 401
    plain_client = TestClient(create_app())
    r401 = plain_client.post(
        "/api/v1/compare/audit",
        json={
            "contract_type": "rental",
            "v2_text": "第一条 提前三十日书面通知即可解约，押金按期退还。",
            "changes": [
                {
                    "change_id": "chg_1",
                    "change_type": "modified",
                    "v1_text": "提前退租押金全扣",
                    "v2_text": "提前三十日书面通知即可解约",
                }
            ],
            "unchanged_count": 5,
        },
    )
    assert r401.status_code == 401

    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(facts=GlobalFacts()),
            CompareClauseLLM: lambda _m: CompareClauseLLM(
                verdict="risk_resolved",
                risk_level="safe",
                title="风险已化解",
                change_summary="已删去霸王罚则",
                analysis="改后符合法律规定",
                evidence_quote="提前三十日书面通知即可解约",
                citations=[],
                risk_tags=[],
                negotiation=None,
            ),
        }
    )
    app = create_app()
    app.dependency_overrides[get_gateway] = lambda: gw
    client = TestClient(app)

    headers = {
        "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
        "X-LLM-API-Key": "sk-compare-secret-123",
        "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
    }
    with client.stream(
        "POST",
        "/api/v1/compare/audit",
        json={
            "contract_type": "rental",
            "v2_text": "第一条 提前三十日书面通知即可解约，押金按期退还。",
            "changes": [
                {
                    "change_id": "chg_1",
                    "change_type": "modified",
                    "v1_text": "提前退租押金全扣",
                    "v2_text": "提前三十日书面通知即可解约",
                }
            ],
            "unchanged_count": 5,
        },
        headers=headers,
    ) as r200:
        assert r200.status_code == 200
        assert "no-transform" in (r200.headers.get("cache-control") or "")
        body = "".join(r200.iter_text())
    assert "event: compare_triage" in body
    assert "event: change_result" in body
    assert "event: compare_summary" in body
    assert "sk-compare-secret-123" not in body
