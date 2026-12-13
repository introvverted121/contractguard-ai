import asyncio
import contextlib
import json
from collections.abc import AsyncIterator, Callable
from typing import Any, TypeVar

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ValidationError

from app.api.deps import build_llm_config_from_dict
from app.core.comparator import run_compare_audit
from app.core.followup_agent import run_followup
from app.core.llm import LLMConfig, LLMGateway, OpenAICompatGateway
from app.core.orchestrator import AuditEvent, run_audit
from app.models import AuditRequest, CompareAuditRequest, FollowUpRequest
from app.security.log_filter import redact_secrets
from app.settings import get_settings

router = APIRouter(prefix="/api/v1/ws", tags=["ws"])
T = TypeVar("T", bound=BaseModel)


def _create_gateway(ws: WebSocket, cfg: LLMConfig) -> LLMGateway:
    factory = getattr(ws.app.state, "ws_gateway_factory", None)
    if callable(factory):
        return factory(cfg)
    return OpenAICompatGateway(cfg)


async def _send_error_and_close(
    ws: WebSocket, code: str, message: str, *, close_code: int = 1008, fatal: bool = True
) -> None:
    with contextlib.suppress(Exception):
        await ws.send_text(
            json.dumps(
                {"event": "error", "data": {"code": code, "message": message, "fatal": fatal}},
                ensure_ascii=False,
            )
        )
        await ws.close(code=close_code)


async def _run_ws_stream(
    ws: WebSocket,
    schema: type[T],
    runner: Callable[[T, LLMGateway, Any], AsyncIterator[AuditEvent]],
    *,
    use_semaphore: bool,
) -> None:
    """无状态 WebSocket 流式推送通用执行器（支持首帧 BYOK 鉴权、SSRF 校验与 15s 心跳）。"""
    await ws.accept()
    kb = getattr(ws.app.state, "kb", None)
    if kb is None:
        await _send_error_and_close(ws, "kb_unavailable", "法律知识库尚未加载", close_code=1011)
        return

    try:
        frame = await asyncio.wait_for(ws.receive_json(), timeout=15.0)
    except (TimeoutError, WebSocketDisconnect, ValueError, RuntimeError):
        await _send_error_and_close(ws, "invalid_frame", "未收到有效的首帧配置载荷")
        return

    if not isinstance(frame, dict):
        await _send_error_and_close(ws, "invalid_frame", "首帧载荷必须是 JSON 对象")
        return

    auth = frame.get("auth")
    payload_raw = frame.get("payload")
    if not isinstance(auth, dict) or not isinstance(payload_raw, dict):
        await _send_error_and_close(ws, "invalid_frame", "首帧缺少 auth 或 payload 对象")
        return

    settings = getattr(ws.app.state, "settings", None) or get_settings()
    try:
        llm_cfg = build_llm_config_from_dict(auth, bool(settings.allow_insecure_llm_urls))
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, dict) else {"code": "auth_error", "message": str(exc.detail)}
        await _send_error_and_close(ws, str(detail.get("code", "auth_error")), str(detail.get("message", "鉴权失败")))
        return

    try:
        payload = schema.model_validate(payload_raw)
    except ValidationError as exc:
        await _send_error_and_close(ws, "validation_error", str(exc.errors()[:2]))
        return

    sem = ws.app.state.audit_semaphore if use_semaphore else None
    if sem is not None:
        if sem.locked():
            await _send_error_and_close(ws, "busy", "当前并发审查任务已满，请稍后再试", close_code=1013)
            return
        await sem.acquire()

    gateway = _create_gateway(ws, llm_cfg)
    send_lock = asyncio.Lock()

    async def _send_json_frame(event_name: str, data: dict[str, Any]) -> None:
        async with send_lock:
            await ws.send_text(
                json.dumps({"event": event_name, "data": data}, ensure_ascii=False)
            )

    async def _heartbeat() -> None:
        while True:
            await asyncio.sleep(15.0)
            await _send_json_frame("ping", {})

    async def _stream_events() -> None:
        async for ev in runner(payload, gateway, kb):
            await _send_json_frame(ev.event, ev.data)

    async def _watch_disconnect() -> None:
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                return

    hb_task = asyncio.create_task(_heartbeat())
    stream_task = asyncio.create_task(_stream_events())
    disc_task = asyncio.create_task(_watch_disconnect())

    try:
        done, _ = await asyncio.wait(
            [stream_task, disc_task], return_when=asyncio.FIRST_COMPLETED
        )
        if disc_task in done and stream_task not in done:
            stream_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await stream_task
        elif stream_task in done:
            exc = stream_task.exception()
            if exc is not None and not isinstance(exc, WebSocketDisconnect):
                with contextlib.suppress(Exception):
                    await _send_json_frame(
                        "error",
                        {"code": "stream_aborted", "message": redact_secrets(str(exc)), "fatal": True},
                    )
    except WebSocketDisconnect:
        pass
    finally:
        for t in (hb_task, disc_task, stream_task):
            if not t.done():
                t.cancel()
                with contextlib.suppress(asyncio.CancelledError, WebSocketDisconnect, Exception):
                    await t
        if sem is not None:
            sem.release()
        await gateway.aclose()
        with contextlib.suppress(Exception):
            await ws.close()


@router.websocket("/audit")
async def ws_audit(ws: WebSocket) -> None:
    """WebSocket 零缓冲流式合同审查端点。"""
    await _run_ws_stream(
        ws,
        AuditRequest,
        lambda body, gw, kb: run_audit(body.text, body.contract_type, gw, kb),
        use_semaphore=True,
    )


@router.websocket("/compare/audit")
async def ws_compare_audit(ws: WebSocket) -> None:
    """WebSocket 零缓冲流式合同修订防暗坑对比复审端点。"""
    await _run_ws_stream(ws, CompareAuditRequest, run_compare_audit, use_semaphore=True)


@router.websocket("/followup")
async def ws_followup(ws: WebSocket) -> None:
    """WebSocket 零缓冲流式单条款多轮追问端点。"""
    await _run_ws_stream(ws, FollowUpRequest, run_followup, use_semaphore=False)