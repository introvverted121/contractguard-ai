import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_gateway
from app.core.vision import extract_text
from app.main import create_app
from tests.fakes import FakeGateway


@pytest.fixture
def byok_vision_headers() -> dict[str, str]:
    return {
        "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
        "X-LLM-API-Key": "sk-vision-secret",
        "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
        "X-Vision-Model": "Qwen/Qwen2.5-VL-72B-Instruct",
    }


@pytest.fixture
def byok_headers() -> dict[str, str]:
    return {
        "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
        "X-LLM-API-Key": "sk-vision-secret",
        "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
    }


@pytest.fixture
def jpg() -> bytes:
    return b"\xff\xd8\xff\xe0" + b"\x00" * 64


def _make_client(has_vision: bool = True, vision_texts: list[str] | None = None) -> tuple[TestClient, FakeGateway]:
    gw = FakeGateway({}, has_vision=has_vision, vision_texts=vision_texts)
    app = create_app()
    app.dependency_overrides[get_gateway] = lambda: gw
    return TestClient(app), gw


def test_rejects_too_many_files(byok_vision_headers: dict[str, str], jpg: bytes):
    client, gw = _make_client(has_vision=True)
    files = [("files", (f"{i}.jpg", jpg, "image/jpeg")) for i in range(6)]
    r = client.post("/api/v1/parse/vision", files=files, headers=byok_vision_headers)
    assert r.status_code == 413
    assert r.json()["code"] == "too_many_files"
    assert gw.closed is True


def test_rejects_oversized_file(byok_vision_headers: dict[str, str]):
    client, gw = _make_client(has_vision=True)
    big_jpg = b"\xff\xd8\xff\xe0" + b"a" * (4 * 1024 * 1024 + 1)
    r = client.post(
        "/api/v1/parse/vision",
        files=[("files", ("big.jpg", big_jpg, "image/jpeg"))],
        headers=byok_vision_headers,
    )
    assert r.status_code == 413
    assert r.json()["code"] == "file_too_large"
    assert gw.closed is True


def test_rejects_non_image(byok_vision_headers: dict[str, str]):
    client, gw = _make_client(has_vision=True)
    r = client.post(
        "/api/v1/parse/vision",
        files=[("files", ("a.pdf", b"%PDF-1.4", "application/pdf"))],
        headers=byok_vision_headers,
    )
    assert r.status_code == 415
    assert r.json()["code"] == "unsupported_media_type"
    assert gw.closed is True


def test_requires_vision_config(byok_headers: dict[str, str], jpg: bytes):
    client, gw = _make_client(has_vision=False)
    r = client.post(
        "/api/v1/parse/vision",
        files=[("files", ("a.jpg", jpg, "image/jpeg"))],
        headers=byok_headers,
    )
    assert r.status_code == 400
    assert r.json()["code"] == "vision_not_configured"
    assert gw.closed is True


async def test_pages_joined_in_order():
    gw = FakeGateway({}, vision_texts=["第一页", "第二页"])
    text, usage = await extract_text([(b"a", "image/jpeg"), (b"b", "image/jpeg")], gw)
    assert text == "第一页\n\n第二页"
    assert usage.prompt_tokens > 0


def test_vision_parse_http_success(byok_vision_headers: dict[str, str], jpg: bytes):
    client, gw = _make_client(has_vision=True, vision_texts=["第一页", "第二页"])
    files = [
        ("files", ("1.jpg", jpg, "image/jpeg")),
        ("files", ("2.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 32, "image/png")),
    ]
    r = client.post("/api/v1/parse/vision", files=files, headers=byok_vision_headers)
    assert r.status_code == 200
    data = r.json()
    assert data["text"] == "第一页\n\n第二页"
    assert data["usage"]["prompt_tokens"] > 0
    assert gw.closed is True
