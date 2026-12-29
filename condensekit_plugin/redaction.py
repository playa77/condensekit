"""Mutable secret registry and redaction used by every log and status surface."""

from __future__ import annotations

import logging
import re
import threading

_BEARER = re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._~+/=\-]+")
_SECRET_PARAM = re.compile(
    r"(?i)((?:api[_-]?key|token|authorization|x-api-key)\s*[:=]\s*[\"']?)(?!Bearer\b)[^\s\"',}]+"
)


class SecretRegistry:
    def __init__(self) -> None:
        self._values: set[str] = set()
        self._lock = threading.Lock()

    def add(self, *values: str | None) -> None:
        with self._lock:
            for value in values:
                if value and len(value) >= 3:
                    self._values.add(value)

    def redact(self, text: str) -> str:
        with self._lock:
            values = sorted(self._values, key=len, reverse=True)
        for value in values:
            text = text.replace(value, "[REDACTED]")
        text = _BEARER.sub(r"\1[REDACTED]", text)
        return _SECRET_PARAM.sub(r"\1[REDACTED]", text)


SECRETS = SecretRegistry()


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            message = record.getMessage()
        except Exception:  # pragma: no cover - defensive logging boundary
            return True
        clean = SECRETS.redact(message)
        if record.exc_info:
            formatter = logging.Formatter()
            clean += "\n" + SECRETS.redact(formatter.formatException(record.exc_info))
            record.exc_info = None
            record.exc_text = None
        record.msg = clean
        record.args = ()
        return True
