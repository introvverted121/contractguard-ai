from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.api.deps import LLMConfig, get_llm_config

router = APIRouter(prefix="/api/v1", tags=["misc"])


@router.get("/health")
async def health(request: Request) -> dict[str, str | int]:
    """健康检查端点，返回服务状态与已加载的知识库法条数。"""
    kb = getattr(request.app.state, "kb", None)
    kb_chunks = len(kb.chunks) if kb is not None else 0
    return {"status": "ok", "kb_chunks": kb_chunks}


@router.post("/byok/test")
async def byok_test(cfg: Annotated[LLMConfig, Depends(get_llm_config)]) -> dict[str, bool]:
    """占位连通测试接口（Task 10 补全真实探活）。"""
    _ = cfg
    return {"ok": True}
