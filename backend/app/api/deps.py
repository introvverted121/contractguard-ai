from dataclasses import dataclass

from fastapi import HTTPException, Request

from app.security.ssrf import UnsafeURLError, validate_base_url
from app.settings import get_settings


@dataclass(frozen=True)
class EndpointConfig:
    base_url: str
    api_key: str
    model: str

    def __repr__(self) -> str:
        return f"EndpointConfig(base_url={self.base_url!r}, api_key='***', model={self.model!r})"


@dataclass
class LLMConfig:
    chat: EndpointConfig
    vision: EndpointConfig | None = None
    embed: EndpointConfig | None = None


def _clean_header(request: Request, name: str) -> str:
    return request.headers.get(name, "").strip()


def _validate_url_or_400(url: str, allow_insecure: bool) -> str:
    try:
        return validate_base_url(url, allow_insecure=allow_insecure)
    except UnsafeURLError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "unsafe_base_url", "message": str(exc)},
        ) from exc


async def get_llm_config(request: Request) -> LLMConfig:
    """从 BYOK 请求头解析各能力端点配置，缺必填头返回 401，SSRF 校验失败返回 400。"""
    base_url = _clean_header(request, "X-LLM-Base-URL")
    api_key = _clean_header(request, "X-LLM-API-Key")
    chat_model = _clean_header(request, "X-LLM-Chat-Model")

    if not base_url or not api_key or not chat_model:
        raise HTTPException(
            status_code=401,
            detail={"code": "byok_missing", "message": "请先配置 API Base URL、API Key 与 Chat 模型"},
        )

    settings = getattr(request.app.state, "settings", None) or get_settings()
    allow_insecure = bool(settings.allow_insecure_llm_urls)
    safe_chat_url = _validate_url_or_400(base_url, allow_insecure)
    chat_ep = EndpointConfig(base_url=safe_chat_url, api_key=api_key, model=chat_model)

    vision_model = _clean_header(request, "X-Vision-Model")
    vision_ep: EndpointConfig | None = None
    if vision_model:
        v_url_raw = _clean_header(request, "X-Vision-Base-URL")
        v_url = _validate_url_or_400(v_url_raw, allow_insecure) if v_url_raw else safe_chat_url
        v_key = _clean_header(request, "X-Vision-API-Key") or api_key
        vision_ep = EndpointConfig(base_url=v_url, api_key=v_key, model=vision_model)

    embed_model = _clean_header(request, "X-Embed-Model")
    embed_ep: EndpointConfig | None = None
    if embed_model:
        e_url_raw = _clean_header(request, "X-Embed-Base-URL")
        e_url = _validate_url_or_400(e_url_raw, allow_insecure) if e_url_raw else safe_chat_url
        e_key = _clean_header(request, "X-Embed-API-Key") or api_key
        embed_ep = EndpointConfig(base_url=e_url, api_key=e_key, model=embed_model)

    return LLMConfig(chat=chat_ep, vision=vision_ep, embed=embed_ep)
