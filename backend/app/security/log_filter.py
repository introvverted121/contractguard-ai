import logging
import re
from typing import Any

_SK_PATTERN = re.compile(r"sk-[A-Za-z0-9_\-]{8,}")
_API_KEY_PATTERN = re.compile(r'(?i)(api[-_ ]?key["\':=\s]+)\S+')


def redact_secrets(text: str) -> str:
    """脱敏字符串中可能出现的 API Key。"""
    masked = _SK_PATTERN.sub("sk-***", text)
    return _API_KEY_PATTERN.sub(r"\1***", masked)


def _redact_value(val: Any) -> Any:
    if isinstance(val, str):
        return redact_secrets(val)
    if isinstance(val, tuple):
        return tuple(_redact_value(v) for v in val)
    if isinstance(val, dict):
        return {k: _redact_value(v) for k, v in val.items()}
    return val


class SecretRedactingFilter(logging.Filter):
    """日志脱敏过滤器，确保任何情况下都不会打印 BYOK API Key。"""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_secrets(record.msg)
        if record.args:
            record.args = _redact_value(record.args)
        return True
