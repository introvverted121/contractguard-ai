import socket

import httpx
import pytest
from openai import APIConnectionError, APIStatusError, AuthenticationError

from app.api import routes_misc


def _fake_response(status_code: int) -> httpx.Response:
    req = httpx.Request("GET", "https://api.siliconflow.cn/v1/models")
    return httpx.Response(status_code=status_code, request=req)


@pytest.fixture
def public_dns(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("223.5.5.5", 443))],
    )


def test_byok_models_missing_headers_returns_401(client):
    r = client.post("/api/v1/byok/models")
    assert r.status_code == 401
    assert r.json()["code"] == "byok_missing"


def test_byok_models_ssrf_private_ip_returns_400(client):
    for url in (
        "http://api.siliconflow.cn/v1",
        "https://100.100.100.200/latest/meta-data",
        "https://169.254.169.254/v1",
        "https://127.0.0.1:8000/v1",
    ):
        r = client.post(
            "/api/v1/byok/models",
            headers={
                "X-LLM-Base-URL": url,
                "X-LLM-API-Key": "sk-test-ssrf-block",
            },
        )
        assert r.status_code == 400
        assert r.json()["code"] == "unsafe_base_url"


def test_byok_models_classifies_and_filters_models(client, monkeypatch, public_dns):
    async def fake_fetch(base_url: str, api_key: str) -> list[str]:
        assert base_url == "https://api.siliconflow.cn/v1"
        assert api_key == "sk-test-classify-123"
        return [
            "Qwen/Qwen2.5-72B-Instruct",
            "deepseek-ai/DeepSeek-V3",
            "Qwen/Qwen3-VL-32B-Instruct",
            "BAAI/bge-m3",
            "text-embedding-3-small",
            "BAAI/bge-reranker-v2-m3",
            "black-forest-labs/FLUX.1-schnell",
            "openai/whisper-large-v3",
            "my-custom-finetuned-model",
        ]

    monkeypatch.setattr(routes_misc, "fetch_provider_models", fake_fetch)

    r = client.post(
        "/api/v1/byok/models",
        headers={
            "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
            "X-LLM-API-Key": "sk-test-classify-123",
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["supported"] is True
    assert "Qwen/Qwen2.5-72B-Instruct" in data["chat_models"]
    assert "deepseek-ai/DeepSeek-V3" in data["chat_models"]
    assert "my-custom-finetuned-model" in data["chat_models"]
    # 主力模型应优先排在自定义模型前
    assert data["chat_models"].index("Qwen/Qwen2.5-72B-Instruct") < data["chat_models"].index(
        "my-custom-finetuned-model"
    )
    assert data["vision_models"] == ["Qwen/Qwen3-VL-32B-Instruct"]
    assert set(data["embed_models"]) == {"BAAI/bge-m3", "text-embedding-3-small"}
    assert "BAAI/bge-m3" in data["indexed_embed_models"]
    # 重排/生图/语音应被过滤
    all_joined = " ".join(data["all_models"])
    assert "reranker" not in all_joined
    assert "FLUX" not in all_joined
    assert "whisper" not in all_joined
    assert "sk-test-classify-123" not in r.text


def test_byok_models_404_graceful_fallback(client, monkeypatch, public_dns):
    async def fake_fetch(_base_url: str, _api_key: str) -> list[str]:
        raise APIStatusError(
            "Not Found",
            response=_fake_response(404),
            body=None,
        )

    monkeypatch.setattr(routes_misc, "fetch_provider_models", fake_fetch)

    r = client.post(
        "/api/v1/byok/models",
        headers={
            "X-LLM-Base-URL": "https://ark.cn-beijing.volces.com/api/v3",
            "X-LLM-API-Key": "sk-ark-secret-123456",
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["supported"] is False
    assert data["chat_models"] == []
    assert "未开放模型列表" in (data["error"] or "")
    assert "sk-ark-secret-123456" not in r.text


def test_byok_models_401_invalid_key_redacts_secret(client, monkeypatch, public_dns):
    secret = "sk-invalid-secret-key-99999"

    async def fake_fetch(_base_url: str, _api_key: str) -> list[str]:
        raise AuthenticationError(
            f"Incorrect API key provided: {secret}",
            response=_fake_response(401),
            body=None,
        )

    monkeypatch.setattr(routes_misc, "fetch_provider_models", fake_fetch)

    r = client.post(
        "/api/v1/byok/models",
        headers={
            "X-LLM-Base-URL": "https://api.openai.com/v1",
            "X-LLM-API-Key": secret,
        },
    )
    assert r.status_code == 401
    assert r.json()["code"] == "invalid_api_key"
    assert secret not in r.text


def test_byok_models_network_error_graceful_fallback(client, monkeypatch, public_dns):
    async def fake_fetch(_base_url: str, _api_key: str) -> list[str]:
        req = httpx.Request("GET", "https://api.openai.com/v1/models")
        raise APIConnectionError(request=req)

    monkeypatch.setattr(routes_misc, "fetch_provider_models", fake_fetch)

    r = client.post(
        "/api/v1/byok/models",
        headers={
            "X-LLM-Base-URL": "https://api.openai.com/v1",
            "X-LLM-API-Key": "sk-network-test-123",
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["supported"] is False
    assert data["error"]
