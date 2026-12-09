import socket

import pytest
from starlette.requests import Request

from app.api.deps import EndpointConfig, get_llm_config
from app.settings import Settings


@pytest.fixture
def public_dns(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("223.5.5.5", 443))],
    )


def _make_request(headers: dict[str, str], allow_insecure: bool = False) -> Request:
    raw_headers = [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in headers.items()]
    app = type("App", (), {"state": type("State", (), {"settings": Settings(allow_insecure_llm_urls=allow_insecure)})()})()
    scope = {"type": "http", "headers": raw_headers, "app": app}
    return Request(scope)


def test_missing_headers_401(client):
    r = client.post("/api/v1/byok/test")
    assert r.status_code == 401
    assert r.json()["code"] == "byok_missing"


def test_endpoint_repr_hides_key():
    ep = EndpointConfig("https://api.siliconflow.cn/v1", "sk-secret-123456", "m")
    assert "sk-secret-123456" not in repr(ep)


async def test_optional_groups_inherit_main(public_dns):
    req = _make_request(
        {
            "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
            "X-LLM-API-Key": "sk-test-key",
            "X-LLM-Chat-Model": "Qwen/Qwen2.5-72B-Instruct",
            "X-Embed-Model": "BAAI/bge-m3",
        }
    )
    cfg = await get_llm_config(req)
    assert cfg.embed is not None
    assert cfg.embed.base_url == cfg.chat.base_url
    assert cfg.embed.api_key == cfg.chat.api_key
    assert cfg.embed.model == "BAAI/bge-m3"
    assert cfg.vision is None
