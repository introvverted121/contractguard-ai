import json
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sse_starlette.sse import EventSourceResponse

from app.api.deps import get_gateway
from app.core.followup_agent import run_followup
from app.core.llm import LLMGateway, LLMOutputError
from app.core.orchestrator import run_audit
from app.core.prompts import build_negotiation_messages
from app.models import AuditRequest, FollowUpRequest, NegotiateRequest, Negotiation
from app.security.log_filter import redact_secrets

router = APIRouter(prefix="/api/v1", tags=["audit"])


@router.post("/audit")
async def audit_contract(
    body: AuditRequest,
    request: Request,
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> EventSourceResponse:
    """流式执行两阶段合同避坑审查并推送 SSE 事件。"""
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
            async for ev in run_audit(body.text, body.contract_type, gateway, kb):
                yield {
                    "event": ev.event,
                    "data": json.dumps(ev.data, ensure_ascii=False),
                }
        except Exception as exc:  # noqa: BLE001 - 流内异常兜底推送 error 事件并安全释放资源
            yield {
                "event": "error",
                "data": json.dumps(
                    {"code": "audit_aborted", "message": redact_secrets(str(exc))},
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


@router.post("/negotiate", response_model=Negotiation)
async def negotiate_clause(
    body: NegotiateRequest,
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> Negotiation:
    """按需为低风险或补充条款生成温和/坚定双风格沟通话术。"""
    try:
        msgs = build_negotiation_messages(body.clause_text, body.contract_type, body.analysis)
        res, _ = await gateway.chat_json(msgs, Negotiation)
        return res
    except LLMOutputError as exc:
        raise HTTPException(
            status_code=502,
            detail={"code": "llm_output_invalid", "message": str(exc)},
        ) from exc
    finally:
        await gateway.aclose()


@router.post("/followup")
async def followup_clause(
    body: FollowUpRequest,
    request: Request,
    gateway: Annotated[LLMGateway, Depends(get_gateway)],
) -> EventSourceResponse:
    """围绕单条合同条款执行带法条检索与规则计算工具的多轮流式追问。"""
    kb = getattr(request.app.state, "kb", None)
    if kb is None:
        await gateway.aclose()
        raise HTTPException(
            status_code=503,
            detail={"code": "kb_unavailable", "message": "法律知识库尚未加载"},
        )

    async def event_stream() -> AsyncIterator[dict[str, str]]:
        yield {"comment": " " * 4096}
        try:
            async for ev in run_followup(body, gateway, kb):
                yield {
                    "event": ev.event,
                    "data": json.dumps(ev.data, ensure_ascii=False),
                }
        except Exception as exc:  # noqa: BLE001 - 流内异常兜底推送 error 事件并安全关闭网关
            yield {
                "event": "error",
                "data": json.dumps(
                    {"code": "followup_failed", "message": redact_secrets(str(exc))},
                    ensure_ascii=False,
                ),
            }
        finally:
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
