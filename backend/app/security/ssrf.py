import ipaddress
import socket
from urllib.parse import urlparse

_CGNAT_NET = ipaddress.ip_network("100.64.0.0/10")
_LINK_LOCAL_V4 = ipaddress.ip_network("169.254.0.0/16")
_FORBIDDEN_HOSTNAMES = {"localhost", "localhost.localdomain"}


class UnsafeURLError(ValueError):
    """当自定义模型 BaseURL 存在 SSRF 风险或不满足 HTTPS 要求时抛出。"""


def _is_forbidden_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return _is_forbidden_ip(ip.ipv4_mapped)
    if (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return True
    if isinstance(ip, ipaddress.IPv4Address):
        return ip in _CGNAT_NET or ip in _LINK_LOCAL_V4
    return False


def validate_base_url(url: str, allow_insecure: bool = False) -> str:
    """校验用户传入的 OpenAI 兼容端点 URL，防范 SSRF 与明文传输。"""
    cleaned = url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    if not parsed.scheme or not parsed.netloc or not parsed.hostname:
        raise UnsafeURLError("无效的模型 API Base URL")

    scheme = parsed.scheme.lower()
    if allow_insecure:
        if scheme not in ("http", "https"):
            raise UnsafeURLError("仅支持 http 或 https 协议")
        return cleaned

    if scheme != "https":
        raise UnsafeURLError("生产环境强制要求使用 HTTPS Base URL")

    host = parsed.hostname.strip().lower()
    if host in _FORBIDDEN_HOSTNAMES or host.endswith((".local", ".internal")):
        raise UnsafeURLError("禁止访问本地或内网域名")

    # 若 host 本身就是 IP 字面量，先直接校验
    try:
        literal_ip = ipaddress.ip_address(host)
    except ValueError:
        literal_ip = None

    if literal_ip is not None:
        if _is_forbidden_ip(literal_ip):
            raise UnsafeURLError("禁止访问环回、私网或云元数据地址")
        return cleaned

    port = parsed.port or 443
    try:
        addr_infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise UnsafeURLError(f"无法解析目标域名: {host}") from exc

    if not addr_infos:
        raise UnsafeURLError(f"域名未返回有效 IP: {host}")

    for info in addr_infos:
        raw_ip = info[4][0].split("%")[0]
        try:
            ip = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise UnsafeURLError(f"无效的解析 IP 地址: {raw_ip}") from exc
        if _is_forbidden_ip(ip):
            raise UnsafeURLError("目标域名解析至受限私网或保留地址，已拦截")

    return cleaned
