"""In-memory text-transform jobs for the Text tools tab.

No text, result or job metadata is persisted to disk. The single worker lane is
independent from the sequential batch runner and shares the provider settings.
"""

from __future__ import annotations

import logging
import queue
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from .engine import proofread, translate
from .errors import Cancelled, CondenseError, ValidationError
from .llm import ProviderSettings
from .words import count_plain

_logger = logging.getLogger("condensekit")

TEXT_ACTIONS = {"translate", "properly"}


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


@dataclass
class TextJob:
    id: str
    action: str
    text: str
    status: str = "queued"
    cancel: threading.Event | None = None
    result: str | None = None
    error: str = ""
    direction: str = ""
    words_in: int = 0
    words_out: int = 0
    chunks: int = 0
    created_at: str = ""


class TextTransformManager:
    """One interactive text-transform lane with in-memory results only."""

    def __init__(self) -> None:
        self._jobs: dict[str, TextJob] = {}
        self._order: list[str] = []
        self._lock = threading.RLock()
        self._queue: queue.Queue[str] = queue.Queue()
        self._stopping = False
        self._worker: threading.Thread | None = None
        self._provider_factory: Callable[[], tuple[ProviderSettings, int]] | None = None

    def set_provider_factory(self, factory: Callable[[], tuple[ProviderSettings, int]]) -> None:
        self._provider_factory = factory

    def start(self) -> None:
        if self._worker is not None and self._worker.is_alive():
            return
        self._worker = threading.Thread(target=self._run, name="condensekit-text-tools", daemon=True)
        self._worker.start()

    def submit(self, text: Any, action: Any) -> dict:
        if action not in TEXT_ACTIONS:
            raise ValidationError("Action must be translate or properly")
        if not isinstance(text, str) or not text.strip():
            raise ValidationError("Enter some text to transform")
        job = TextJob(
            id="tx_" + uuid.uuid4().hex[:12],
            action=action,
            text=text,
            cancel=threading.Event(),
            words_in=count_plain(text),
            created_at=_now(),
        )
        with self._lock:
            self._jobs[job.id] = job
            self._order.append(job.id)
            if len(self._order) > 50:
                dropped = self._order[:-50]
                self._order = self._order[-50:]
                for old_id in dropped:
                    old = self._jobs.get(old_id)
                    if old is not None and old.status not in {"queued", "running"}:
                        self._jobs.pop(old_id, None)
        self.start()
        self._queue.put(job.id)
        _logger.info("Text job %s action=%s status=queued words_in=%d", job.id, job.action, job.words_in)
        return self.public(job)

    def _run(self) -> None:
        while not self._stopping:
            try:
                job_id = self._queue.get(timeout=0.25)
            except queue.Empty:
                continue
            with self._lock:
                job = self._jobs.get(job_id)
            if job is None or job.status == "cancelled":
                continue
            job.status = "running"
            _logger.info("Text job %s action=%s status=running", job.id, job.action)
            started = time.monotonic()
            try:
                if self._provider_factory is None:
                    raise CondenseError("Provider settings unavailable")
                provider, context = self._provider_factory()
                if job.action == "translate":
                    result = translate(
                        job.text,
                        "auto",
                        provider,
                        context_window_tokens=context,
                        cancel=job.cancel,
                    )
                    content = result.content.lower()
                else:
                    result = proofread(
                        job.text,
                        provider,
                        context_window_tokens=context,
                        cancel=job.cancel,
                    )
                    content = result.content
                if job.cancel is not None and job.cancel.is_set():
                    raise Cancelled("Text operation cancelled")
                job.result = content
                job.direction = result.direction
                job.words_in = result.words_in
                job.words_out = count_plain(content)
                job.chunks = result.chunks
                job.status = "completed"
            except Cancelled:
                job.status = "cancelled"
                job.error = "Cancelled"
            except Exception as exc:  # isolate every failure from the worker loop
                if job.cancel is not None and job.cancel.is_set():
                    job.status = "cancelled"
                    job.error = "Cancelled"
                else:
                    job.status = "error"
                    job.error = str(exc) or "Text operation failed"
            elapsed_ms = int((time.monotonic() - started) * 1000)
            if job.status == "error":
                _logger.error(
                    "Text job %s action=%s status=error words_in=%d words_out=%d elapsed_ms=%d",
                    job.id, job.action, job.words_in, job.words_out, elapsed_ms,
                )
            _logger.info(
                "Text job %s action=%s status=%s words_in=%d words_out=%d elapsed_ms=%d",
                job.id,
                job.action,
                job.status,
                job.words_in,
                job.words_out,
                elapsed_ms,
            )

    def cancel(self, job_id: str) -> dict:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise CondenseError("Unknown text operation")
            if job.status == "queued":
                job.status = "cancelled"
                job.error = "Cancelled"
                if job.cancel is not None:
                    job.cancel.set()
                _logger.info(
                    "Text job %s action=%s status=%s words_in=%d words_out=%d",
                    job.id,
                    job.action,
                    job.status,
                    job.words_in,
                    job.words_out,
                )
            elif job.status == "running" and job.cancel is not None:
                job.cancel.set()
                _logger.info("Text job %s action=%s cancel_requested", job.id, job.action)
            return self.public(job)

    def get(self, job_id: str) -> dict:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise CondenseError("Unknown text operation")
            return self.public(job)

    @staticmethod
    def public(job: TextJob) -> dict:
        return {
            "id": job.id,
            "action": job.action,
            "status": job.status,
            "result": job.result,
            "error": job.error,
            "direction": job.direction,
            "words_in": job.words_in,
            "words_out": job.words_out,
            "chunks": job.chunks,
            "created_at": job.created_at,
        }
