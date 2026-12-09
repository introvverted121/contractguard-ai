import logging

from fastapi import FastAPI

from app.api.routes_misc import router as misc_router
from app.security.log_filter import SecretRedactingFilter
from app.settings import get_settings


def _install_log_filter() -> None:
    """在根日志器上安装脱敏过滤器，避免重复添加。"""
    root_logger = logging.getLogger()
    if not any(isinstance(f, SecretRedactingFilter) for f in root_logger.filters):
        root_logger.addFilter(SecretRedactingFilter())


def create_app() -> FastAPI:
    """创建并配置 FastAPI 应用实例。"""
    settings = get_settings()
    logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))
    _install_log_filter()

    app = FastAPI(title="ContractGuard AI", version="0.1.0")
    app.state.settings = settings
    app.state.kb = None
    app.include_router(misc_router)
    return app
