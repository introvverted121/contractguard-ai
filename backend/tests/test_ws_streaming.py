import json
import socket

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import create_app
from app.models import (
    CitationRef,
    ClauseAuditLLM,
    CompareClauseLLM,
    GlobalFacts,
    Negotiation,
    TriageResult,
)
from tests.fakes import FakeGateway


@pytest.fixture
def public_dns(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("223.5.5.5", 443))],
    )


def _receive_all_ws_events(ws) -> list[dict]:
    events: list[dict] = []
    while True:
        try:
            raw = ws.receive_text()
        except WebSocketDisconnect:
            break
        ev = json.loads(raw)
        if ev.get("event") == "ping":
            continue
        events.append(ev)
        if ev.get("event") == "done":
            break
        if ev.get("event") == "error" and ev.get("data", {}).get("fatal"):
            break
    return events


def test_ws_audit_streams_all_events_without_secret(public_dns):
    neg = Negotiation(
        polite="建议调整押金",
        firm="不得无条件扣押金",
        suggested_revision="按实际损失协商",
    )
    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(deposit_forfeit_unconditional=True, fact_sources={"deposit_forfeit_unconditional": ["c001"]}),
                suspect_clause_ids=["c001"],
            ),
            ClauseAuditLLM: lambda _m: ClauseAuditLLM(
                risk_level="high",
                title="押金风险",
                analysis="无条件扣押金违法",
                evidence_quote="押金不予退还",
                citations=[CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条")],
                risk_tags=["deposit"],
                negotiation=neg,
            ),
        }
    )
    app = create_app()
    app.state.ws_gateway_factory = lambda _cfg: gw
    client = TestClient(app)

    secret = "sk-ws-super-secret-8888"
    with client.websocket_connect("/api/v1/ws/audit") as ws:
        ws.send_json(
            {
                "auth": {
                    "base_url": "https://api.siliconflow.cn/v1",
                    "api_key": secret,
                    "chat_model": "Qwen/Qwen2.5-72B-Instruct",
                },
                "payload": {
                    "text": "房屋租赁合同\n甲方：张三\n乙方：李四\n第一条 提前退租押金不予退还。",
                    "contract_type": "rental",
                },
            }
        )
        events = _receive_all_ws_events(ws)

    names = [e["event"] for e in events]
    assert names[0] == "meta"
    assert "clauses" in names
    assert "triage" in names
    assert "clause_result" in names
    assert "summary" in names
    assert names[-1] == "done"
    assert secret not in json.dumps(events, ensure_ascii=False)
    assert gw.closed is True


def test_ws_compare_and_followup_streams(public_dns):
    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(facts=GlobalFacts()),
            CompareClauseLLM: lambda _m: CompareClauseLLM(
                verdict="risk_resolved",
                risk_level="safe",
                title="押金风险消除",
                change_summary="改为按期全额退还押金",
                analysis="符合规范",
                evidence_quote="退租后三日内全额退还押金",
                citations=[],
                risk_tags=[],
                negotiation=None,
            ),
        },
        stream_tokens=["该条款", "已合规。"],
    )
    app = create_app()
    app.state.ws_gateway_factory = lambda _cfg: gw
    client = TestClient(app)
    auth = {
        "base_url": "https://api.siliconflow.cn/v1",
        "api_key": "sk-ws-compare-key",
        "chat_model": "Qwen/Qwen2.5-72B-Instruct",
    }

    with client.websocket_connect("/api/v1/ws/compare/audit") as ws:
        ws.send_json(
            {
                "auth": auth,
                "payload": {
                    "contract_type": "rental",
                    "v2_text": "第一条 退租后三日内全额退还押金，不存在任何扣除。",
                    "changes": [
                        {
                            "change_id": "chg_1",
                            "change_type": "modified",
                            "v1_text": "第一条 押金全额扣除",
                            "v2_text": "第一条 退租后三日内全额退还押金",
                        }
                    ],
                    "unchanged_count": 3,
                },
            }
        )
        comp_events = _receive_all_ws_events(ws)
    assert [e["event"] for e in comp_events][-2:] == ["compare_summary", "done"]

    with client.websocket_connect("/api/v1/ws/followup") as ws:
        ws.send_json(
            {
                "auth": auth,
                "payload": {
                    "contract_type": "rental",
                    "clause_text": "退租后三日内全额退还押金",
                    "audit_summary": "常规条款",
                    "history": [],
                    "question": "这句写得安全吗？",
                },
            }
        )
        fu_events = _receive_all_ws_events(ws)
    tokens = [e["data"]["text"] for e in fu_events if e["event"] == "token"]
    assert "".join(tokens) == "该条款已合规。"
    assert fu_events[-1]["event"] == "done"


def test_ws_rejects_missing_key_and_ssrf_url():
    client = TestClient(create_app())

    with client.websocket_connect("/api/v1/ws/audit") as ws:
        ws.send_json(
            {
                "auth": {"base_url": "https://api.siliconflow.cn/v1", "api_key": "", "chat_model": "m"},
                "payload": {"text": "合同正文至少需要二十个字符以上才行", "contract_type": "rental"},
            }
        )
        events = _receive_all_ws_events(ws)
    assert events[0]["event"] == "error"
    assert events[0]["data"]["code"] == "byok_missing"

    with client.websocket_connect("/api/v1/ws/audit") as ws:
        ws.send_json(
            {
                "auth": {"base_url": "https://127.0.0.1/v1", "api_key": "sk-123", "chat_model": "m"},
                "payload": {"text": "合同正文至少需要二十个字符以上才行", "contract_type": "rental"},
            }
        )
        events = _receive_all_ws_events(ws)
    assert events[0]["event"] == "error"
    assert events[0]["data"]["code"] == "unsafe_base_url"


def test_sse_headers_and_4kb_padding_present():
    from app.api.deps import get_gateway

    gw = FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(facts=GlobalFacts()),
        }
    )
    app = create_app()
    app.dependency_overrides[get_gateway] = lambda: gw
    client = TestClient(app)

    with client.stream(
        "POST",
        "/api/v1/audit",
        json={"text": "房屋租赁合同\n第一条 正常约定双方权利义务。", "contract_type": "rental"},
        headers={
            "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
            "X-LLM-API-Key": "sk-sse-pad-key",
            "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
        },
    ) as r:
        assert r.status_code == 200
        assert r.headers.get("x-accel-buffering") == "no"
        assert "no-transform" in (r.headers.get("cache-control") or "")
        assert r.headers.get("content-encoding") == "identity"
        body = "".join(r.iter_text())
    assert (":" + " " * 1024) in body
