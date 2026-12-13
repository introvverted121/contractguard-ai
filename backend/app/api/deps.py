from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request

from app.core.llm import EndpointConfig, LLMConfig, LLMGateway, OpenAICompatGateway
from app.security.ssrf import UnsafeURLError, validate_base_url
from app.settings import get_settings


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


def build_llm_config_from_dict(auth: dict[str, Any], allow_insecure: bool) -> LLMConfig:
    """从字典（HTTP Header 解析或 WS 首帧）构建多能力 LLMConfig 并强制校验 SSRF。"""
    base_url = str(auth.get("base_url") or "").strip()
    api_key = str(auth.get("api_key") or "").strip()
    chat_model = str(auth.get("chat_model") or "").strip()

    if not base_url or not api_key or not chat_model:
        raise HTTPException(
            status_code=401,
            detail={"code": "byok_missing", "message": "请先配置 API Base URL、API Key 与 Chat 模型"},
        )

    safe_chat_url = _validate_url_or_400(base_url, allow_insecure)
    chat_ep = EndpointConfig(base_url=safe_chat_url, api_key=api_key, model=chat_model)

    vision_model = str(auth.get("vision_model") or "").strip()
    vision_ep: EndpointConfig | None = None
    if vision_model:
        v_url_raw = str(auth.get("vision_base_url") or "").strip()
        v_url = _validate_url_or_400(v_url_raw, allow_insecure) if v_url_raw else safe_chat_url
        v_key = str(auth.get("vision_api_key") or "").strip() or api_key
        vision_ep = EndpointConfig(base_url=v_url, api_key=v_key, model=vision_model)

    embed_model = str(auth.get("embed_model") or "").strip()
    embed_ep: EndpointConfig | None = None
    if embed_model:
        e_url_raw = str(auth.get("embed_base_url") or "").strip()
        e_url = _validate_url_or_400(e_url_raw, allow_insecure) if e_url_raw else safe_chat_url
        e_key = str(auth.get("embed_api_key") or "").strip() or api_key
        embed_ep = EndpointConfig(base_url=e_url, api_key=e_key, model=embed_model)

    return LLMConfig(chat=chat_ep, vision=vision_ep, embed=embed_ep)


async def get_base_endpoint(request: Request) -> tuple[str, str]:
    """仅解析并校验 BaseURL 与 API Key，供模型列表拉取等不指定具体模型的接口复用。"""
    base_url = _clean_header(request, "X-LLM-Base-URL")
    api_key = _clean_header(request, "X-LLM-API-Key")
    if not base_url or not api_key:
        raise HTTPException(
            status_code=401,
            detail={"code": "byok_missing", "message": "请先填写 API Base URL 与 API Key"},
        )
    settings = getattr(request.app.state, "settings", None) or get_settings()
    safe_url = _validate_url_or_400(base_url, bool(settings.allow_insecure_llm_urls))
    return safe_url, api_key


async def get_llm_config(request: Request) -> LLMConfig:
    """从 BYOK 请求头解析各能力端点配置，缺必填头返回 401，SSRF 校验失败返回 400。"""
    settings = getattr(request.app.state, "settings", None) or get_settings()
    return build_llm_config_from_dict(
        {
            "base_url": _clean_header(request, "X-LLM-Base-URL"),
            "api_key": _clean_header(request, "X-LLM-API-Key"),
            "chat_model": _clean_header(request, "X-LLM-Chat-Model"),
            "vision_model": _clean_header(request, "X-Vision-Model"),
            "vision_base_url": _clean_header(request, "X-Vision-Base-URL"),
            "vision_api_key": _clean_header(request, "X-Vision-API-Key"),
            "embed_model": _clean_header(request, "X-Embed-Model"),
            "embed_base_url": _clean_header(request, "X-Embed-Base-URL"),
            "embed_api_key": _clean_header(request, "X-Embed-API-Key"),
        },
        allow_insecure=bool(settings.allow_insecure_llm_urls),
    )


async def get_gateway(cfg: Annotated[LLMConfig, Depends(get_llm_config)]) -> LLMGateway:
    """FastAPI 依赖注入点，测试可通过 dependency_overrides 替换为 FakeGateway。"""
    return OpenAICompatGateway(cfg)
