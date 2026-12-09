import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_gateway
from app.core.followup_agent import run_followup
from app.core.kb import load_kb
from app.main import create_app
from app.models import ContractType, FollowUpRequest
from tests.fakes import FakeGateway


@pytest.fixture(scope="module")
def kb():
    kb_dir = Path(__file__).resolve().parents[1] / "knowledge"
    return load_kb(kb_dir)


def tool_call(name: str, args: dict, call_id: str = "tc_1") -> dict:
    return {
        "role": "assistant",
        "content": "",
        "tool_calls": [
            {
                "id": call_id,
                "type": "function",
                "function": {"name": name, "arguments": json.dumps(args, ensure_ascii=False)},
            }
        ],
    }


def raw_tool_call(name: str, raw_args: str, call_id: str = "tc_bad") -> dict:
    return {
        "role": "assistant",
        "content": "",
        "tool_calls": [
            {
                "id": call_id,
                "type": "function",
                "function": {"name": name, "arguments": raw_args},
            }
        ],
    }


def final() -> dict:
    return {"role": "assistant", "content": ""}


def make_req(
    question: str,
    contract_type: ContractType = "rental",
    clause_text: str = "第二条 乙方提前退租的，押金不予退还。",
) -> FollowUpRequest:
    return FollowUpRequest(
        contract_type=contract_type,
        clause_text=clause_text,
        audit_summary="该条款存在无条件没收押金的高危风险。",
        history=[],
        question=question,
    )


async def test_tool_loop_then_stream(kb):
    gw = FakeGateway(
        {},
        tool_turns=[
            tool_call("search_legal_kb", {"query": "押金不予退还", "domain": "rental"}),
            final(),
        ],
        stream_tokens=["可以", "主张退还"],
    )
    evs = [e async for e in run_followup(make_req("押金不退合法吗"), gw, kb)]
    assert [e.event for e in evs] == ["tool_call", "token", "token", "done"]
    tc_data = evs[0].data
    assert tc_data["name"] == "search_legal_kb"
    assert tc_data["args"] == {"query": "押金不予退还", "domain": "rental"}
    assert tc_data["result_preview"]
    assert evs[-1].data["usage"]["prompt_tokens"] > 0


async def test_tool_loop_capped_at_three(kb):
    gw = FakeGateway(
        {},
        tool_turns=[tool_call("search_legal_kb", {"query": "押金", "domain": "rental"})] * 5,
        stream_tokens=["答"],
    )
    evs = [e async for e in run_followup(make_req("q"), gw, kb)]
    assert sum(e.event == "tool_call" for e in evs) == 3
    assert any(e.event == "token" and e.data["text"] == "答" for e in evs)
    assert evs[-1].event == "done"


async def test_bad_tool_args_do_not_crash(kb):
    gw = FakeGateway(
        {},
        tool_turns=[raw_tool_call("run_rule_calculator", "{not json"), final()],
        stream_tokens=["好"],
    )
    evs = [e async for e in run_followup(make_req("q"), gw, kb)]
    assert evs[0].event == "tool_call"
    assert "参数" in evs[0].data["result_preview"] or "JSON" in evs[0].data["result_preview"]
    assert evs[-1].event == "done"


async def test_rule_calculator_tool_and_unknown_rule(kb):
    gw = FakeGateway(
        {},
        tool_turns=[
            tool_call(
                "run_rule_calculator",
                {
                    "rule_id": "check_probation_compliance",
                    "params": {"contract_term_months": 12, "probation_months": 6},
                },
                call_id="tc_ok",
            ),
            tool_call(
                "run_rule_calculator",
                {"rule_id": "non_existent_rule", "params": {}},
                call_id="tc_unknown",
            ),
            final(),
        ],
        stream_tokens=["结论"],
    )
    evs = [e async for e in run_followup(make_req("试用期是否超限", "labor"), gw, kb)]
    tool_evs = [e for e in evs if e.event == "tool_call"]
    assert len(tool_evs) == 2
    assert "probation_too_long" in tool_evs[0].data["result_preview"]
    assert "未知" in tool_evs[1].data["result_preview"] or "错误" in tool_evs[1].data["result_preview"]
    assert evs[-1].event == "done"


def test_followup_http_sse_endpoint():
    gw = FakeGateway(
        {},
        tool_turns=[
            tool_call("search_legal_kb", {"query": "押金", "domain": "rental"}),
            final(),
        ],
        stream_tokens=["建议与房东", "协商退还剩余押金"],
    )
    app = create_app()
    app.dependency_overrides[get_gateway] = lambda: gw
    client = TestClient(app)

    headers = {
        "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
        "X-LLM-API-Key": "sk-test-secret",
        "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
    }
    payload = {
        "contract_type": "rental",
        "clause_text": "乙方提前退租，押金不予退还。",
        "audit_summary": "存在高危押金没收风险",
        "history": [{"role": "user", "content": "这条能改吗？"}],
        "question": "具体依据哪条法律？",
    }
    with client.stream("POST", "/api/v1/followup", json=payload, headers=headers) as r:
        assert r.status_code == 200
        assert r.headers.get("x-accel-buffering") == "no"
        body = "".join(r.iter_text())

    assert "event: tool_call" in body
    assert "event: token" in body
    assert "event: done" in body
    assert gw.closed is True
