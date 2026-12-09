import socket

import pytest

from app.security.ssrf import UnsafeURLError, validate_base_url


@pytest.fixture
def public_dns(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda host, port, *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("223.5.5.5", 443))],
    )


@pytest.mark.parametrize(
    "url",
    [
        "http://api.x.com/v1",
        "https://127.0.0.1/v1",
        "https://10.0.0.5/v1",
        "https://169.254.169.254/",
        "https://100.100.100.200/",
        "https://[::1]/",
    ],
)
def test_rejects_unsafe(url: str, public_dns):
    with pytest.raises(UnsafeURLError):
        validate_base_url(url, allow_insecure=False)


def test_rejects_hostname_resolving_private(monkeypatch):
    monkeypatch.setattr(
        socket,
        "getaddrinfo",
        lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("192.168.1.2", 443))],
    )
    with pytest.raises(UnsafeURLError):
        validate_base_url("https://evil.example.com/v1", allow_insecure=False)


def test_allows_public_https(public_dns):
    assert validate_base_url("https://api.siliconflow.cn/v1", False) == "https://api.siliconflow.cn/v1"


def test_insecure_flag_allows_localhost():
    assert validate_base_url("http://127.0.0.1:9999/v1", True) == "http://127.0.0.1:9999/v1"
