import asyncio
import logging
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes_audit import router as audit_router
from app.api.routes_compare import router as compare_router
from app.api.routes_misc import router as misc_router
from app.api.routes_parse import router as parse_router
from app.api.routes_ws import router as ws_router
from app.core.kb import load_kb
from app.core.retriever import tokenize
from app.security.log_filter import SecretRedactingFilter
from app.settings import get_settings


def _install_log_filter() -> None:
    """在根日志器上安装脱敏过滤器，避免重复添加。"""
    root_logger = logging.getLogger()
    if not any(isinstance(f, SecretRedactingFilter) for f in root_logger.filters):
        root_logger.addFilter(SecretRedactingFilter())


def create_app(static_dir: Path | None = None) -> FastAPI:
    """创建并配置 FastAPI 应用实例。"""
    settings = get_settings()
    logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))
    _install_log_filter()

    app = FastAPI(title="ContractGuard AI", version="0.1.0")
    app.state.settings = settings
    app.state.audit_semaphore = asyncio.Semaphore(settings.max_concurrent_audits)
    kb_dir = settings.kb_dir
    if (kb_dir / "build" / "chunks.json").exists() or (
        (kb_dir / "sources").exists() and (kb_dir / "traps.yaml").exists()
    ):
        app.state.kb = load_kb(kb_dir)
        # 启动期预热 jieba 与领域自定义词典，避免首个请求冷启动抖动
        tokenize("合同条款预热")
    else:
        app.state.kb = None

    @app.exception_handler(HTTPException)
    async def _http_exception_handler(_req: Request, exc: HTTPException) -> JSONResponse:
        if isinstance(exc.detail, dict) and "code" in exc.detail:
            return JSONResponse(status_code=exc.status_code, content=exc.detail)
        return JSONResponse(
            status_code=exc.status_code,
            content={"code": f"http_{exc.status_code}", "message": str(exc.detail)},
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_exception_handler(
        _req: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={"code": "validation_error", "message": str(exc.errors()[:2])},
        )

    app.include_router(misc_router)
    app.include_router(audit_router)
    app.include_router(compare_router)
    app.include_router(parse_router)
    app.include_router(ws_router)

    static_root = static_dir if static_dir is not None else (Path(__file__).resolve().parent / "static")
    index_file = static_root / "index.html"
    if index_file.is_file():
        assets_dir = static_root / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        resolved_root = static_root.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        async def _spa_fallback(full_path: str) -> FileResponse:
            clean = full_path.lstrip("/")
            if clean == "api" or clean.startswith("api/"):
                raise HTTPException(
                    status_code=404,
                    detail={"code": "not_found", "message": "接口不存在"},
                )
            if clean:
                candidate = (resolved_root / clean).resolve()
                if candidate.is_relative_to(resolved_root) and candidate.is_file():
                    return FileResponse(candidate)
            return FileResponse(index_file)

    return app
