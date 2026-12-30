"""Disk-backed working documents with immutable revisions and a quick lane."""

from __future__ import annotations

import json
import logging
import queue
import threading
import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .engine import proofread, translate
from .errors import Cancelled, CondenseError, RevisionConflict, ValidationError
from .llm import ProviderSettings
from .output import write_private_replace
from .paths import data_dir, ensure_private_dir

_logger = logging.getLogger("condensekit")


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _read_json(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return default


def _write_json(path: Path, data: Any) -> None:
    ensure_private_dir(path.parent)
    write_private_replace(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


class WorkStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or (data_dir() / "workdocs")
        ensure_private_dir(self.root)
        self._lock = threading.RLock()

    def _dir(self, doc_id: str) -> Path:
        if not doc_id or any(ch not in "abcdefghijklmnopqrstuvwxyz0123456789-_" for ch in doc_id):
            raise ValidationError("Invalid working document id")
        return self.root / doc_id

    def _load(self, doc_id: str) -> dict:
        data = _read_json(self._dir(doc_id) / "doc.json", None)
        if data is None:
            raise CondenseError(f"Unknown working document: {doc_id}")
        return data

    def _save(self, data: dict) -> None:
        _write_json(self._dir(data["id"]) / "doc.json", data)

    def list_documents(self) -> list[dict]:
        with self._lock:
            docs = []
            for path in sorted(self.root.glob("*/doc.json")):
                data = _read_json(path, None)
                if data:
                    docs.append(self._summary(data))
            return docs

    @staticmethod
    def _summary(data: dict) -> dict:
        head = next((r for r in data["revisions"] if r["id"] == data["head_rev"]), None)
        return {
            "id": data["id"],
            "title": data["title"],
            "source_kind": data.get("source_kind", "paste"),
            "source_path": data.get("source_path"),
            "head_rev": data["head_rev"],
            "created_at": data["created_at"],
            "updated_at": data["updated_at"],
            "revision_count": len(data["revisions"]),
            "last_operation": head.get("operation", "initial") if head else "",
        }

    def _new_id(self) -> str:
        return "wd_" + uuid.uuid4().hex[:16]

    def _revision_file(self, doc_id: str, rev_id: str) -> Path:
        return self._dir(doc_id) / "revisions" / f"{rev_id}.md"

    def create(self, text: str, *, title: str = "Untitled", source_kind: str = "paste", source_path: str | None = None) -> dict:
        with self._lock:
            doc_id = self._new_id()
            now = _now()
            ensure_private_dir(self._dir(doc_id) / "revisions")
            data: dict[str, Any] = {
                "id": doc_id,
                "title": title.strip() or "Untitled",
                "source_kind": source_kind,
                "source_path": source_path,
                "head_rev": "",
                "created_at": now,
                "updated_at": now,
                "revisions": [],
            }
            revision = self._write_revision(data, text, parent=None, operation="initial", meta={})
            self._save(data)
            return self.get(doc_id, revision["id"])

    def _write_revision(self, data: dict, text: str, *, parent: str | None, operation: str, meta: dict) -> dict:
        rev_id = "rv_" + uuid.uuid4().hex[:16]
        path = self._revision_file(data["id"], rev_id)
        write_private_replace(path, text)
        revision = {
            "id": rev_id,
            "parent": parent,
            "operation": operation,
            "meta": meta,
            "created_at": _now(),
            "chars": len(text),
            "words": len(text.split()),
        }
        data["revisions"].append(revision)
        data["head_rev"] = rev_id
        data["updated_at"] = revision["created_at"]
        return revision

    def get(self, doc_id: str, revision: str | None = None) -> dict:
        with self._lock:
            data = self._load(doc_id)
            rev_id = revision or data["head_rev"]
            match = next((r for r in data["revisions"] if r["id"] == rev_id), None)
            if match is None:
                raise CondenseError(f"Unknown revision: {rev_id}")
            path = self._revision_file(doc_id, rev_id)
            try:
                text = path.read_text(encoding="utf-8")
            except OSError as exc:
                raise CondenseError(f"Revision file is missing: {rev_id}") from exc
            result = self._summary(data)
            result["revision"] = match
            result["text"] = text
            result["revisions"] = data["revisions"]
            result["head_text"] = data["head_rev"] == rev_id
            return result

    def save(self, doc_id: str, *, text: str, parent: str, operation: str = "edit", meta: dict | None = None) -> dict:
        with self._lock:
            data = self._load(doc_id)
            if parent != data["head_rev"]:
                raise RevisionConflict("The document changed in another window", head=data["head_rev"])
            revision = self._write_revision(data, text, parent=parent, operation=operation, meta=meta or {})
            self._save(data)
            return self.get(doc_id, revision["id"])

    def replace_head_from(self, doc_id: str, *, source_rev: str, parent: str, operation: str, meta: dict | None = None) -> dict:
        with self._lock:
            source = self.get(doc_id, source_rev)
            return self.save(doc_id, text=source["text"], parent=parent, operation=operation, meta=meta or {})

    def delete(self, doc_id: str) -> None:
        import shutil

        with self._lock:
            directory = self._dir(doc_id)
            self._load(doc_id)
            shutil.rmtree(directory)


@dataclass
class QuickJob:
    id: str
    doc_id: str
    parent_rev: str
    operation: str
    target: str
    status: str = "queued"
    cancel: threading.Event | None = None
    result_rev: str | None = None
    error: str = ""
    direction: str = ""
    words_in: int = 0
    words_out: int = 0
    chunks: int = 0
    stale: bool = False
    created_at: str = ""


class QuickManager:
    """A single interactive lane, independent from the sequential batch worker."""

    def __init__(self, store: WorkStore) -> None:
        self.store = store
        self._jobs: dict[str, QuickJob] = {}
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
        self._worker = threading.Thread(target=self._run, name="condensekit-quick", daemon=True)
        self._worker.start()

    def submit(self, doc_id: str, *, parent_rev: str, operation: str, target: str = "auto") -> dict:
        if operation not in {"translate", "proofread"}:
            raise ValidationError("Quick operations are translate and proofread")
        if target not in {"auto", "en", "de"}:
            raise ValidationError("Translation target must be auto, en or de")
        current = self.store.get(doc_id, parent_rev)
        if not current["text"].strip():
            raise ValidationError("The working document is empty")
        job = QuickJob(
            id="qk_" + uuid.uuid4().hex[:12],
            doc_id=doc_id,
            parent_rev=parent_rev,
            operation=operation,
            target=target,
            cancel=threading.Event(),
            created_at=_now(),
        )
        with self._lock:
            self._jobs[job.id] = job
            self._order.append(job.id)
            self._order = self._order[-50:]
        self.start()
        self._queue.put(job.id)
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
            try:
                doc = self.store.get(job.doc_id, job.parent_rev)
                if self._provider_factory is None:
                    raise CondenseError("Provider settings unavailable")
                provider, context = self._provider_factory()
                if job.operation == "translate":
                    result = translate(
                        doc["text"], job.target, provider,
                        context_window_tokens=context, cancel=job.cancel,
                    )
                    meta = {"target_language": result.direction.split("→")[-1], "direction": result.direction}
                    op_name = "translate"
                else:
                    result = proofread(
                        doc["text"], provider, context_window_tokens=context, cancel=job.cancel,
                    )
                    meta = {}
                    op_name = "proofread"
                if job.cancel is not None and job.cancel.is_set():
                    raise Cancelled("Quick operation cancelled")
                # Re-check the current parent. The result is still saved; it is merely
                # proposed rather than silently replacing newer edits.
                latest = self.store.get(job.doc_id)
                stale = latest["head_rev"] != job.parent_rev
                if stale:
                    # Save under a synthetic child of the original parent via a separate
                    # branch lineage is not representable with one head; preserve the result
                    # as a disconnected "proposed" revision by writing content through the
                    # revision file and recording it with parent=old, then restoring head.
                    rev = self._save_proposed(job, result.content, meta)
                    job.stale = True
                    job.result_rev = rev
                else:
                    saved = self.store.save(
                        job.doc_id, text=result.content + ("" if result.content.endswith("\n") else "\n"),
                        parent=job.parent_rev, operation=op_name, meta=meta,
                    )
                    job.result_rev = saved["revision"]["id"]
                job.direction = result.direction
                job.words_in = result.words_in
                job.words_out = result.words_out
                job.chunks = result.chunks
                job.status = "completed"
            except Cancelled:
                job.status = "cancelled"
                job.error = "Cancelled"
            except Exception as exc:  # isolate every failure from the worker loop
                if job.status != "cancelled":
                    job.status = "error"
                    job.error = str(exc)
            _logger.info("Quick %s %s %s", job.operation, job.doc_id, job.status.upper())

    def _save_proposed(self, job: QuickJob, content: str, meta: dict) -> str:
        """Store a result without advancing HEAD; it can be applied via a normal save."""
        text = content + ("" if content.endswith("\n") else "\n")
        with self.store._lock:
            data = self.store._load(job.doc_id)
            old_head = data["head_rev"]
            old_updated = data["updated_at"]
            rev = self.store._write_revision(data, text, parent=job.parent_rev, operation=job.operation, meta={**meta, "proposed": True})
            data["head_rev"] = old_head
            data["updated_at"] = old_updated
            # _write_revision appended the proposed branch to the history but HEAD
            # is restored: it stays addressable by id without replacing newer work.
            self.store._save(data)
            return rev["id"]

    def cancel(self, job_id: str) -> dict:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise CondenseError("Unknown quick operation")
            if job.status == "queued":
                job.status = "cancelled"
                job.error = "Cancelled"
                if job.cancel is not None:
                    job.cancel.set()
            elif job.status == "running" and job.cancel is not None:
                job.cancel.set()
            return self.public(job)

    def get(self, job_id: str) -> dict:
        with self._lock:
            job = self._jobs.get(job_id)
            if job is None:
                raise CondenseError("Unknown quick operation")
            return self.public(job)

    def list(self) -> list[dict]:
        with self._lock:
            return [self.public(self._jobs[jid]) for jid in self._order if jid in self._jobs]

    @staticmethod
    def public(job: QuickJob) -> dict:
        return {
            "id": job.id,
            "doc_id": job.doc_id,
            "parent_rev": job.parent_rev,
            "operation": job.operation,
            "target": job.target,
            "status": job.status,
            "result_rev": job.result_rev,
            "error": job.error,
            "direction": job.direction,
            "words_in": job.words_in,
            "words_out": job.words_out,
            "chunks": job.chunks,
            "stale": job.stale,
            "created_at": job.created_at,
        }
