from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from openai import APIStatusError, AsyncOpenAI, AuthenticationError

from app.api.deps import get_base_endpoint, get_gateway
from app.core.kb import EMBED_INDEX_FILES
from app.core.llm import LLMGateway
from app.models import RetrievalMode
from app.security.log_filter import redact_secrets

router = APIRouter(prefix="/api/v1", tags=["misc"])

_EXCLUDED_KEYWORDS = (
    "rerank",
    "whisper",
    "tts",
    "dall-e",
    "flux",
    "stable-diffusion",
    "cogview",
    "wanx",
    "speech",
    "audio",
    "moderation",
    "realtime",
    "sora",
)
_EMBED_KEYWORDS = ("embed", "bge-", "/bge", "embedding")
_VISION_KEYWORDS = (
    "-vl",
    "vl-",
    "vision",
    "4v",
    "gpt-4o",
    "gpt-4.1",
    "gpt-5",
    "gemini",
    "claude-3",
    "claude-sonnet",
    "claude-opus",
    "claude-haiku",
    "qvq",
    "pixtral",
    "kimi-vl",
)
_PRIORITY_CHAT_KEYWORDS = (
    "qwen",
    "deepseek",
    "glm",
    "kimi",
    "moonshot",
    "doubao",
    "hunyuan",
    "gpt-4",
    "gpt-5",
    "gemini",
    "claude",
    "minimax",
)


async def fetch_provider_models(base_url: str, api_key: str) -> list[str]:
    """向 OpenAI 兼容端点拉取当前 Key 可访问的模型 ID 列表。"""
    client = AsyncOpenAI(base_url=base_url, api_key=api_key, timeout=15.0, max_retries=0)
    try:
        resp = await client.models.list()
        items = getattr(resp, "data", None) or []
        return [str(item.id).strip() for item in items if getattr(item, "id", None)]
    finally:
        await client.close()


def _classify_models(raw_ids: list[str], indexed_embeds: set[str]) -> dict[str, Any]:
    """过滤非文本模型并智能分类为对话、视觉与向量模型列表。"""
    unique_ids = sorted({mid.strip() for mid in raw_ids if mid and mid.strip()})
    chat_models: list[str] = []
    vision_models: list[str] = []
    embed_models: list[str] = []
    all_models: list[str] = []

    for mid in unique_ids:
        low = mid.lower()
        if any(kw in low for kw in _EXCLUDED_KEYWORDS):
            continue
        all_models.append(mid)
        if any(kw in low for kw in _EMBED_KEYWORDS):
            embed_models.append(mid)
        elif any(kw in low for kw in _VISION_KEYWORDS):
            vision_models.append(mid)
            # 多模态通用旗舰（如 GPT-4o / Gemini / Claude）同时也可做对话模型
            if not any(v_only in low for v_only in ("-vl", "vl-", "vision", "qvq")):
                chat_models.append(mid)
        else:
            chat_models.append(mid)

    def _chat_sort_key(mid: str) -> tuple[int, str]:
        low = mid.lower()
        is_mainstream = 0 if any(kw in low for kw in _PRIORITY_CHAT_KEYWORDS) else 1
        return (is_mainstream, low)

    chat_models.sort(key=_chat_sort_key)
    vision_models.sort(key=str.lower)
    embed_models.sort(key=lambda m: (0 if m in indexed_embeds else 1, m.lower()))

    return {
        "supported": True,
        "chat_models": chat_models,
        "vision_models": vision_models,
        "embed_models": embed_models,
        "indexed_embed_models": sorted(set(embed_models) & indexed_embeds),
        "all_models": all_models,
        "error": None,
    }


@router.get("/health")
async def health(request: Request) -> dict[str, str | int]:
    """健康检查端点，返回服务状态与已加载的知识库法条数。"""
    kb = getattr(request.app.state, "kb", None)
    kb_chunks = len(kb.chunks) if kb is not None else 0
    return {"status": "ok", "kb_chunks": kb_chunks}


@router.post("/byok/models")
async def list_byok_models(
    request: Request,
    endpoint: Annotated[tuple[str, str], Depends(get_base_endpoint)],
) -> dict[str, Any]:
    """代理查询服务商可用模型列表并分类返回，无状态不记录 Key。"""
    base_url, api_key = endpoint
    kb = getattr(request.app.state, "kb", None)
    indexed_embeds = set(kb.vectors.keys()) if kb is not None else set(EMBED_INDEX_FILES.keys())

    try:
        raw_ids = await fetch_provider_models(base_url, api_key)
        return _classify_models(raw_ids, indexed_embeds)
    except AuthenticationError as exc:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "invalid_api_key",
                "message": f"API Key 无效或无访问权限（{redact_secrets(str(exc))[:120]}）",
            },
        ) from exc
    except APIStatusError as exc:
        if exc.status_code == 401:
            raise HTTPException(
                status_code=401,
                detail={"code": "invalid_api_key", "message": "API Key 无效或已过期"},
            ) from exc
        if exc.status_code in (403, 404, 405, 501):
            return {
                "supported": False,
                "chat_models": [],
                "vision_models": [],
                "embed_models": [],
                "indexed_embed_models": sorted(indexed_embeds),
                "all_models": [],
                "error": "该服务商接口未开放模型列表，可直接从常用推荐中选择或手动输入模型 ID",
            }
        return {
            "supported": False,
            "chat_models": [],
            "vision_models": [],
            "embed_models": [],
            "indexed_embed_models": sorted(indexed_embeds),
            "all_models": [],
            "error": f"拉取模型列表失败（HTTP {exc.status_code}），可改用常用推荐或手动输入",
        }
    except Exception as exc:  # noqa: BLE001 - 外部接口超时或格式异常时优雅降级为手动选择
        return {
            "supported": False,
            "chat_models": [],
            "vision_models": [],
            "embed_models": [],
            "indexed_embed_models": sorted(indexed_embeds),
            "all_models": [],
            "error": f"模型列表拉取异常：{redact_secrets(str(exc))[:140]}",
        }


@router.post("/byok/test")
async def byok_test(
    request: Request,
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> dict[str, Any]:
    """探测用户 BYOK 模型连通性与实际可用检索模式。"""
    kb = getattr(request.app.state, "kb", None)
    chat_ok = False
    embed_ok: bool | None = None
    errors: list[str] = []

    try:
        try:
            await gateway.ping_chat()
            chat_ok = True
        except Exception as exc:  # noqa: BLE001 - 外部接口连通异常统一捕获并脱敏返回
            errors.append(f"Chat 连通失败: {redact_secrets(str(exc))}")

        if gateway.embed_model is not None:
            try:
                vecs = await gateway.embed(["测试"])
                embed_ok = bool(vecs and vecs[0])
            except Exception as exc:  # noqa: BLE001
                embed_ok = False
                errors.append(f"Embedding 连通失败（将自动降级为 BM25）: {redact_secrets(str(exc))}")

        has_index = kb is not None and gateway.embed_model in kb.vectors
        retrieval_mode: RetrievalMode = (
            "hybrid" if (embed_ok is True and has_index) else "bm25_enhanced_fallback"
        )
        return {
            "chat_ok": chat_ok,
            "embed_ok": embed_ok,
            "vision_configured": gateway.has_vision,
            "retrieval_mode": retrieval_mode,
            "error": "；".join(errors) if errors else None,
        }
    finally:
        await gateway.aclose()
