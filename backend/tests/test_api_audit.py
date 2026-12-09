import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_gateway
from app.main import create_app
from app.models import (
    CitationRef,
    ClauseAuditLLM,
    GlobalFacts,
    Negotiation,
    TriageResult,
)
from tests.fakes import FakeGateway

RENTAL_TEXT = """房屋租赁合同
甲方（出租人）：[甲方姓名]
乙方（承租人）：[乙方姓名]

第一条 房屋坐落于[地址_1]，租赁期限为一年。
第二条 乙方提前退租的，押金不予退还，且需另行支付三个月租金作为违约金。
第三条 租赁期间房屋一切维修费用均由乙方承担，包括自然损耗。
第四条 双方履行本合同应遵守国家法律法规，按时缴纳水电费。
"""


@pytest.fixture
def byok_headers() -> dict[str, str]:
    return {
        "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
        "X-LLM-API-Key": "sk-super-secret-smoke-key-12345",
        "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
    }


@pytest.fixture
def fake_gw() -> FakeGateway:
    neg = Negotiation(
        polite="您好，建议按实际损失调整押金条款。",
        firm="无条件没收押金及过高违约金不符合法规，请修改。",
        suggested_revision="提前解约按实际损失协商补偿。",
    )
    return FakeGateway(
        {
            TriageResult: lambda _m: TriageResult(
                facts=GlobalFacts(deposit_forfeit_unconditional=True, penalty_months_of_rent=3, fact_sources={"deposit_forfeit_unconditional": ["c002"]}),
                suspect_clause_ids=["c002"],
            ),
            ClauseAuditLLM: lambda _m: ClauseAuditLLM(
                risk_level="high",
                title="押金与违约金风险",
                analysis="无条件没收押金且违约金过高",
                evidence_quote="押金不予退还",
                citations=[CitationRef(law_name="中华人民共和国民法典", article_no="第五百八十五条")],
                risk_tags=["deposit"],
                negotiation=neg,
            ),
            Negotiation: lambda _m: neg,
        }
    )


@pytest.fixture
def app_with_fake(fake_gw: FakeGateway):
    app = create_app()
    app.dependency_overrides[get_gateway] = lambda: fake_gw
    return app


@pytest.fixture
def client_with_fake(app_with_fake) -> TestClient:
    return TestClient(app_with_fake)


@pytest.fixture
async def saturate_audit_semaphore(app_with_fake):
    sem = app_with_fake.state.audit_semaphore
    acquired = 0
    while not sem.locked():
        await sem.acquire()
        acquired += 1
    try:
        yield
    finally:
        for _ in range(acquired):
            sem.release()


def test_audit_streams_events(client_with_fake: TestClient, byok_headers: dict[str, str]):
    with client_with_fake.stream(
        "POST",
        "/api/v1/audit",
        json={"text": RENTAL_TEXT, "contract_type": "rental"},
        headers=byok_headers,
    ) as r:
        assert r.status_code == 200
        assert r.headers.get("x-accel-buffering") == "no"
        body = "".join(r.iter_text())
    assert "event: meta" in body
    assert "event: clause_result" in body
    assert "event: done" in body


def test_audit_rejects_oversized_text(client_with_fake: TestClient, byok_headers: dict[str, str]):
    r = client_with_fake.post(
        "/api/v1/audit",
        json={"text": "租" * 30001, "contract_type": "rental"},
        headers=byok_headers,
    )
    assert r.status_code == 422
    assert r.json()["code"] == "validation_error"


def test_audit_rejects_bad_contract_type(client_with_fake: TestClient, byok_headers: dict[str, str]):
    r = client_with_fake.post(
        "/api/v1/audit",
        json={"text": "x" * 50, "contract_type": "loan"},
        headers=byok_headers,
    )
    assert r.status_code == 422


def test_api_key_never_in_stream(client_with_fake: TestClient, byok_headers: dict[str, str]):
    with client_with_fake.stream(
        "POST",
        "/api/v1/audit",
        json={"text": RENTAL_TEXT, "contract_type": "rental"},
        headers=byok_headers,
    ) as r:
        body = "".join(r.iter_text())
    assert byok_headers["X-LLM-API-Key"] not in body


def test_busy_returns_429(
    client_with_fake: TestClient,
    saturate_audit_semaphore,
    byok_headers: dict[str, str],
):
    r = client_with_fake.post(
        "/api/v1/audit",
        json={"text": RENTAL_TEXT, "contract_type": "rental"},
        headers=byok_headers,
    )
    assert r.status_code == 429
    assert r.json()["code"] == "busy"


def test_negotiate_returns_two_styles(client_with_fake: TestClient, byok_headers: dict[str, str]):
    r = client_with_fake.post(
        "/api/v1/negotiate",
        json={
            "contract_type": "rental",
            "clause_text": "押金不予退还",
            "analysis": "不得无条件没收押金",
        },
        headers=byok_headers,
    )
    assert r.status_code == 200
    j = r.json()
    assert j["polite"] and j["firm"] and j["suggested_revision"]
