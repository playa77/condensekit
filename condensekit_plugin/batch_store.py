"""Persistent, server-authoritative batch drafts and run records."""

from __future__ import annotations

import copy
import json
import logging
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .errors import CondenseError, ValidationError
from .naming import SUPPORTED_EXTENSIONS
from .output import write_private_replace
from .paths import data_dir, ensure_private_dir

OPERATIONS = {"summarize", "translate", "proofread", "analyze", "research", "suggest"}
SOURCE_KINDS = {"file", "folder", "url", "youtube"}

_logger = logging.getLogger("condensekit")


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def _read(path: Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return copy.deepcopy(default)
    except (OSError, ValueError) as exc:
        raise CondenseError(f"Cannot read task list state {path}: {exc}") from exc


def _write(path: Path, value: Any) -> None:
    ensure_private_dir(path.parent)
    write_private_replace(path, json.dumps(value, indent=2, ensure_ascii=False) + "\n")


def validate_targets(targets: Any) -> list[str]:
    if targets is None:
        return []
    if not isinstance(targets, list):
        raise ValidationError("targets must be a list")
    result: list[str] = []
    for tag in targets:
        if not isinstance(tag, str):
            raise ValidationError("Target tags are strings")
        tag = tag.lower().strip()
        if tag in {"5x", "10x", "20x"}:
            int(tag[:-1])
        elif tag.endswith("w") and tag[:-1].isdigit() and 20 <= int(tag[:-1]) <= 10_000:
            int(tag[:-1])
        else:
            raise ValidationError(f"Invalid target: {tag}")
        if tag not in result:
            result.append(tag)
    return result


def validate_source(source: Any) -> dict:
    if not isinstance(source, dict):
        raise ValidationError("Each source must be an object")
    kind = source.get("kind")
    if kind not in SOURCE_KINDS:
        raise ValidationError(f"Unknown source kind: {kind}")
    if kind in {"file", "folder"}:
        path = source.get("path")
        if not isinstance(path, str) or not path.startswith("/"):
            raise ValidationError("File and folder sources need an absolute path")
        return {"kind": kind, "path": str(Path(path))}
    if kind == "url":
        url = source.get("url")
        if not isinstance(url, str) or not url.lower().startswith(("http://", "https://")):
            raise ValidationError("Web sources need a full http(s) URL")
        return {"kind": "url", "url": url.strip()}
    if kind == "youtube":
        ref = source.get("ref")
        if not isinstance(ref, str) or not ref.strip():
            raise ValidationError("YouTube sources need a URL or video id")
        return {"kind": "youtube", "ref": ref.strip()}
    raise ValidationError(f"Unknown source kind: {kind}")


def validate_entry(entry: Any) -> dict:
    if not isinstance(entry, dict):
        raise ValidationError("Task must be an object")
    operation = entry.get("operation")
    if operation not in OPERATIONS:
        raise ValidationError(f"Unknown operation: {operation}")
    sources = entry.get("sources")
    if not isinstance(sources, list) or not sources:
        raise ValidationError("A task needs at least one source")
    clean_sources = [validate_source(s) for s in sources]
    result: dict[str, Any] = {
        "id": entry.get("id") if isinstance(entry.get("id"), str) and entry.get("id") else "e_" + uuid.uuid4().hex[:12],
        "operation": operation,
        "sources": clean_sources,
        "targets": validate_targets(entry.get("targets")),
        "analyze": bool(entry.get("analyze", False)),
        "language": entry.get("language", "auto"),
        "instructions": str(entry.get("instructions", "")).strip(),
        "destination": entry.get("destination") or None,
        "created_at": entry.get("created_at") or _now(),
    }
    if result["language"] not in {"auto", "en", "de"}:
        raise ValidationError("Translation language must be auto, en or de")
    destination = result["destination"]
    if destination is not None:
        if not isinstance(destination, str) or not destination.startswith("/"):
            raise ValidationError("Destination must be an absolute folder path")
        result["destination"] = str(Path(destination))
    if operation == "summarize" and not result["targets"] and not result["analyze"]:
        raise ValidationError("Summarize needs a length target, intelligence analysis, or both")
    if operation == "research" and not result["instructions"]:
        raise ValidationError("Deep research needs non-empty instructions")
    if operation == "research" and not destination:
        raise ValidationError("Deep research needs a destination folder")
    if operation in {"summarize", "translate", "proofread", "analyze", "research"}:
        for source in clean_sources:
            if source["kind"] in {"url", "youtube"} and not destination:
                raise ValidationError("Web and YouTube jobs need a destination folder for captures")
    return result


class BatchStore:
    def __init__(self, root: Path | None = None) -> None:
        self.root = root or (data_dir() / "batches")
        ensure_private_dir(self.root)
        ensure_private_dir(self.root / "runs")
        self._lock = threading.RLock()
        self._current_path = self.root / "current.json"
        self._current = _read(self._current_path, {"revision": 0, "entries": []})
        if not isinstance(self._current.get("entries"), list):
            self._current = {"revision": 0, "entries": []}
        self._drop_retired_entries()

    def _drop_retired_entries(self) -> None:
        """Remove queued tasks that referenced the retired working-document source kind."""
        entries = self._current.get("entries", [])
        kept: list[Any] = []
        removed = 0
        for entry in entries:
            sources = entry.get("sources") if isinstance(entry, dict) else None
            has_retired = isinstance(sources, list) and any(
                isinstance(source, dict) and source.get("kind") == "workdoc" for source in sources
            )
            if has_retired:
                removed += 1
            else:
                kept.append(entry)
        if not removed:
            return
        _logger.warning("Removed %d queued task(s) with retired working-document sources", removed)
        self._current = {"revision": int(self._current.get("revision", 0)) + 1, "entries": kept}
        _write(self._current_path, self._current)

    @property
    def revision(self) -> int:
        with self._lock:
            return int(self._current.get("revision", 0))

    def snapshot(self) -> dict:
        with self._lock:
            return copy.deepcopy(self._current)

    def _commit(self, entries: list[dict]) -> dict:
        self._current = {"revision": int(self._current.get("revision", 0)) + 1, "entries": entries}
        _write(self._current_path, self._current)
        return copy.deepcopy(self._current)

    def add(self, entry: dict) -> tuple[dict, dict]:
        clean = validate_entry(entry)
        with self._lock:
            entries = self._current["entries"]
            if any(e["id"] == clean["id"] for e in entries):
                clean["id"] = "e_" + uuid.uuid4().hex[:12]
            entries.append(clean)
            batch = self._commit(entries)
            _logger.info(
                "Task added entry=%s operation=%s sources=%d targets=%s destination=%s",
                clean["id"], clean["operation"], len(clean["sources"]),
                ",".join(clean.get("targets") or []) or "-", "set" if clean.get("destination") else "default",
            )
            return clean, batch

    def update(self, entry_id: str, patch: dict) -> dict:
        with self._lock:
            entries = self._current["entries"]
            for index, entry in enumerate(entries):
                if entry["id"] == entry_id:
                    merged = {**entry, **patch, "id": entry_id, "created_at": entry.get("created_at")}
                    clean = validate_entry(merged)
                    entries[index] = clean
                    self._commit(entries)
                    _logger.info("Task updated entry=%s fields=%s", entry_id, ",".join(sorted(patch)) or "-")
                    return copy.deepcopy(clean)
            raise CondenseError(f"Unknown task: {entry_id}")

    def remove(self, entry_id: str) -> dict:
        with self._lock:
            entries = [e for e in self._current["entries"] if e["id"] != entry_id]
            if len(entries) == len(self._current["entries"]):
                raise CondenseError(f"Unknown task: {entry_id}")
            batch = self._commit(entries)
            _logger.info("Task removed entry=%s remaining=%d", entry_id, len(entries))
            return batch

    def reorder(self, ids: list[str]) -> dict:
        with self._lock:
            entries = self._current["entries"]
            by_id = {e["id"]: e for e in entries}
            if sorted(ids) != sorted(by_id):
                raise ValidationError("Reorder must name every current entry exactly once")
            batch = self._commit([by_id[i] for i in ids])
            _logger.info("Queue reordered entries=%d", len(ids))
            return batch

    def clear(self) -> dict:
        with self._lock:
            removed = len(self._current["entries"])
            batch = self._commit([])
            _logger.info("Queue cleared removed=%d", removed)
            return batch

    def replace(self, entries: list[dict]) -> dict:
        clean = [validate_entry(e) for e in entries]
        with self._lock:
            batch = self._commit(clean)
            _logger.info("Queue replaced entries=%d", len(clean))
            return batch

    def save_run(self, run: dict) -> None:
        with self._lock:
            _write(self.root / "runs" / f"{run['id']}.json", run)
            _write(self.root / "last_run.json", {"id": run["id"]})

    def load_run(self, run_id: str) -> dict | None:
        if not run_id or any(ch not in "run_0123456789abcdef" for ch in run_id):
            return None
        return _read(self.root / "runs" / f"{run_id}.json", None)

    def last_run(self) -> dict | None:
        marker = _read(self.root / "last_run.json", None)
        if not isinstance(marker, dict):
            return None
        return self.load_run(marker.get("id", ""))

    def list_runs(self, limit: int = 20) -> list[dict]:
        paths = sorted((self.root / "runs").glob("run_*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        result = []
        for path in paths[:limit]:
            run = _read(path, None)
            if run:
                result.append(
                    {
                        "id": run["id"],
                        "status": run["status"],
                        "started_at": run.get("started_at"),
                        "finished_at": run.get("finished_at"),
                        "counts": run.get("counts", {}),
                    }
                )
        return result


_ = SUPPORTED_EXTENSIONS
