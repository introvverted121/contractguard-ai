from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request

from app.api.deps import get_gateway
from app.core.llm import LLMGateway
from app.models import RetrievalMode
from app.security.log_filter import redact_secrets

router = APIRouter(prefix="/api/v1", tags=["misc"])


@router.get("/health")
async def health(request: Request) -> dict[str, str | int]:
    """健康检查端点，返回服务状态与已加载的知识库法条数。"""
    kb = getattr(request.app.state, "kb", None)
    kb_chunks = len(kb.chunks) if kb is not None else 0
    return {"status": "ok", "kb_chunks": kb_chunks}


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
