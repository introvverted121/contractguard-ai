import json
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sse_starlette.sse import EventSourceResponse

from app.api.deps import get_gateway
from app.core.comparator import run_compare_audit
from app.core.llm import LLMGateway
from app.models import CompareAuditRequest
from app.security.log_filter import redact_secrets

router = APIRouter(prefix="/api/v1", tags=["compare"])


@router.post("/compare/audit")
async def compare_audit_contract(
    body: CompareAuditRequest,
    request: Request,
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> EventSourceResponse:
    """流式执行 V1 vs V2 合同修订防暗坑增量复审并推送 SSE 事件。"""
    kb = getattr(request.app.state, "kb", None)
    if kb is None:
        await gateway.aclose()
        raise HTTPException(
            status_code=503,
            detail={"code": "kb_unavailable", "message": "法律知识库尚未加载"},
        )

    sem = request.app.state.audit_semaphore
    if sem.locked():
        await gateway.aclose()
        raise HTTPException(
            status_code=429,
            detail={"code": "busy", "message": "当前并发审查任务已满，请稍后再试"},
        )

    await sem.acquire()

    async def event_stream() -> AsyncIterator[dict[str, str]]:
        # 首包发送 4KB SSE 注释填充，冲刷反向代理首包缓冲
        yield {"comment": " " * 4096}
        try:
            async for ev in run_compare_audit(body, gateway, kb):
                yield {
                    "event": ev.event,
                    "data": json.dumps(ev.data, ensure_ascii=False),
                }
        except Exception as exc:  # noqa: BLE001 - 流内异常兜底推送 error 事件并安全释放资源
            yield {
                "event": "error",
                "data": json.dumps(
                    {"code": "compare_aborted", "message": redact_secrets(str(exc))},
                    ensure_ascii=False,
                ),
            }
        finally:
            sem.release()
            await gateway.aclose()

    return EventSourceResponse(
        event_stream(),
        ping=15,
        headers={
            "X-Accel-Buffering": "no",
            "Cache-Control": "no-cache, no-transform",
            "Content-Encoding": "identity",
            "Connection": "keep-alive",
        },
    )