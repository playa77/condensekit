"""Rotating, redacted diagnostic log plus an in-memory cursor for the UI."""

from __future__ import annotations

import logging
import os
import re
import threading
from collections import deque
from datetime import datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

from .paths import ensure_private_dir, log_path
from .redaction import RedactingFilter


class _PrivateRotatingFileHandler(RotatingFileHandler):
    """Rotating handler whose initial file and every rollover stay 0600."""

    def _open(self):  # type: ignore[no-untyped-def]
        stream = super()._open()
        try:
            os.chmod(self.baseFilename, 0o600)
        except OSError:  # pragma: no cover
            pass
        return stream


_lock = threading.Lock()
_configured_path: Path | None = None
_recent: deque[dict] = deque(maxlen=2000)
_seq = 0
_seq_lock = threading.Lock()
_LOG_LINE = re.compile(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) (\w+) (.*)$")


def _seed_recent_from_file(path: Path) -> None:
    """Populate the in-memory UI log from the diagnostic file after a restart."""
    global _seq
    try:
        with path.open(encoding="utf-8", errors="replace") as handle:
            lines = deque(handle, maxlen=500)
    except OSError:
        return
    with _seq_lock:
        for raw in lines:
            raw = raw.rstrip("\n")
            if not raw:
                continue
            match = _LOG_LINE.match(raw)
            logged_at = match.group(1) if match else ""
            level = match.group(2) if match else "INFO"
            text = match.group(3) if match else raw
            if logged_at:
                try:
                    logged_at = datetime.strptime(logged_at, "%Y-%m-%d %H:%M:%S").astimezone().isoformat(timespec="seconds")
                except ValueError:
                    pass
            _seq += 1
            _recent.append(
                {
                    "seq": _seq,
                    "time": logged_at,
                    "level": level,
                    "status": _classify(text),
                    "text": text,
                }
            )


def _classify(level: str) -> str:
    for word in ("FATAL", "ERROR", "SKIPPED", "CANCELLED", "OK"):
        if word in level:
            return word
    return ""


class _MemoryHandler(logging.Handler):
    def emit(self, record: logging.LogRecord) -> None:
        global _seq
        line = record.getMessage()
        with _seq_lock:
            _seq += 1
            seq = _seq
        _recent.append(
            {
                "seq": seq,
                "time": datetime.fromtimestamp(record.created).astimezone().isoformat(timespec="seconds"),
                "level": record.levelname,
                "status": _classify(line) or event_status(record),
                "text": line,
            }
        )


def event_status(record: logging.LogRecord) -> str:
    return getattr(record, "ck_status", "")


class _StatusFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        msg = record.msg if isinstance(record.msg, str) else ""
        for status in ("FATAL", "ERROR", "SKIPPED", "CANCELLED", "OK"):
            if f" {status} " in f" {msg} ":
                record.ck_status = status
                break
        return True


def configure_logging(path: Path | None = None, debug: bool | None = None) -> logging.Logger:
    global _configured_path
    target = (path or log_path()).resolve()
    with _lock:
        logger = logging.getLogger("condensekit")
        if _configured_path == target and logger.handlers:
            return logger
        for handler in list(logger.handlers):
            logger.removeHandler(handler)
            handler.close()
        ensure_private_dir(target.parent)
        level = logging.DEBUG if (debug if debug is not None else bool(os.environ.get("CONDENSEKIT_DEBUG"))) else logging.INFO
        logger.setLevel(level)
        logger.propagate = False
        formatter = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%Y-%m-%d %H:%M:%S")
        redactor = RedactingFilter()
        file_handler = _PrivateRotatingFileHandler(target, maxBytes=2 * 1024 * 1024, backupCount=3, encoding="utf-8")
        file_handler.setFormatter(formatter)
        file_handler.addFilter(redactor)
        file_handler.addFilter(_StatusFilter())
        memory = _MemoryHandler()
        memory.setFormatter(formatter)
        memory.addFilter(redactor)
        memory.addFilter(_StatusFilter())
        stderr = logging.StreamHandler()
        stderr.setFormatter(formatter)
        stderr.addFilter(RedactingFilter())
        stderr.addFilter(_StatusFilter())
        logger.addHandler(file_handler)
        logger.addHandler(memory)
        logger.addHandler(stderr)
        if not _recent:
            _seed_recent_from_file(target)
        _configured_path = target
        return logger


def recent_logs(after: int = 0, limit: int = 300) -> list[dict]:
    with _seq_lock:
        return [entry for entry in _recent if entry["seq"] > after][:limit]


def current_seq() -> int:
    with _seq_lock:
        return _seq


def reset_log_memory() -> None:
    global _seq
    with _seq_lock:
        _recent.clear()
        _seq = 0
