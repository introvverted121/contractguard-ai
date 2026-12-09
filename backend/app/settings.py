from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    """应用运行配置，支持通过环境变量或 .env 覆盖。"""

    model_config = SettingsConfigDict(
        env_file=str(_BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    port: int = 7860
    allow_insecure_llm_urls: bool = False
    max_concurrent_audits: int = 4
    log_level: str = "INFO"
    kb_dir: Path = _BACKEND_DIR / "knowledge"


@lru_cache
def get_settings() -> Settings:
    """返回全局缓存的配置实例。"""
    return Settings()
