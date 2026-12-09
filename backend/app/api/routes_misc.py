from fastapi import APIRouter, Request

router = APIRouter(prefix="/api/v1", tags=["misc"])


@router.get("/health")
async def health(request: Request) -> dict[str, str | int]:
    """健康检查端点，返回服务状态与已加载的知识库法条数。"""
    kb = getattr(request.app.state, "kb", None)
    kb_chunks = len(kb.chunks) if kb is not None else 0
    return {"status": "ok", "kb_chunks": kb_chunks}
