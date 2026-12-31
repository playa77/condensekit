"""Plan expansion and sequential or optional bounded-parallel execution."""

from __future__ import annotations

import copy
import fcntl
import logging
import os
import re
import threading
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .acquisition import capture_text, fetch_web, fetch_youtube
from .batch_store import BatchStore
from .config import ConfigStore
from .engine import (
    auto_translation_target,
    proofread,
    suggest_topics,
    summarize,
    translate,
)
from .errors import (
    BusyError,
    Cancelled,
    CondenseError,
    HermesRunError,
    ModelAuthError,
    OutputExists,
    ValidationError,
)
from .extraction import extract_file, scan_folder
from .hermes_delegate import (
    build_analysis_prompt,
    build_research_prompt,
    extract_report_summary,
    research_slug,
    run_hermes,
)
from .llm import ProviderSettings
from .naming import (
    analysis_output,
    capture_output,
    file_output,
    is_source_name,
    kebab_slug,
    research_output,
    transform_output,
)
from .output import write_new
from .paths import data_dir, ensure_private_dir, research_dir

_logger = logging.getLogger("condensekit")
PARALLEL_LLM_WORKERS = 8
_PARALLEL_WAIT_SLICE = 0.25


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


@dataclass
class PreparedSource:
    kind: str  # file | capture
    display: str
    stem: str
    text: str
    source_kind_for_count: str
    folder: Path
    source_path: Path | None


class BatchRunner:
    def __init__(
        self,
        store: BatchStore,
        config_store: ConfigStore,
        *,
        on_change: Callable[[dict], None] | None = None,
        child_env: Callable[[], dict[str, str]] | None = None,
    ) -> None:
        self.store = store
        self.config_store = config_store
        self.on_change = on_change
        self.child_env = child_env
        self._lock = threading.RLock()
        self._research_lock = threading.Lock()
        self._runs: dict[str, dict] = {}
        self._cancels: dict[str, threading.Event] = {}
        self._lock_handle: Any = None
        self._active_id: str | None = None
        self.lock_path = data_dir() / "runner.lock"
        ensure_private_dir(self.lock_path.parent)
        self._reconcile_last_run()

    def _reconcile_last_run(self) -> None:
        # Another gateway process may own the active run. Only reconcile when
        # the cross-process runner lease is free (the previous owner is gone).
        probe = open(self.lock_path, "a+", encoding="utf-8")
        try:
            fcntl.flock(probe.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            probe.close()
            return
        try:
            self._reconcile_last_run_locked()
        finally:
            try:
                fcntl.flock(probe.fileno(), fcntl.LOCK_UN)
            finally:
                probe.close()

    def _reconcile_last_run_locked(self) -> None:
        last = self.store.last_run()
        if last and last.get("status") == "running":
            last["status"] = "interrupted"
            last["finished_at"] = _now()
            last["fatal"] = "The Hermes backend stopped while this run was active. Start again to skip completed outputs and continue."
            for item in last.get("items", []):
                if item.get("status") in {"running", "queued"}:
                    item["status"] = "cancelled"
                    item["message"] = "Interrupted by backend shutdown"
            last["counts"] = self._counts(last["items"])
            self.store.save_run(last)

    @staticmethod
    def _counts(items: list[dict]) -> dict:
        counts = {"total": len(items), "ok": 0, "skipped": 0, "failed": 0, "cancelled": 0}
        for item in items:
            status = item.get("status")
            if status == "ok":
                counts["ok"] += 1
            elif status == "skipped":
                counts["skipped"] += 1
            elif status == "error":
                counts["failed"] += 1
            elif status == "cancelled":
                counts["cancelled"] += 1
        return counts

    @property
    def active_id(self) -> str | None:
        with self._lock:
            return self._active_id

    def run(self, run_id: str) -> dict | None:
        with self._lock:
            if run_id in self._runs:
                return self._public(self._runs[run_id])
        saved = self.store.load_run(run_id)
        return self._public(saved) if saved else None

    @staticmethod
    def _public(run: dict) -> dict:
        return run

    def _publish(self, run: dict) -> None:
        with self._lock:
            self._runs[run["id"]] = run
            self.store.save_run(run)
        if self.on_change is not None:
            try:
                self.on_change(self._public(run))
            except Exception:  # notification is an accelerator; polling is authoritative
                pass

    def start(self, entries: list[dict], config: dict, provider: ProviderSettings | None) -> dict:
        with self._lock:
            if self._active_id is not None:
                active = self._runs.get(self._active_id)
                if active is None or active.get("status") == "running":
                    raise BusyError("A run is already in progress")
                # Terminal state is published just before the worker releases the
                # lease. Clear that finished run here if a caller starts immediately.
                self._release_active(self._active_id)
            handle = open(self.lock_path, "a+", encoding="utf-8")
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                handle.close()
                raise BusyError("Another Hermes backend is running a CondenseKit run") from None
            self._lock_handle = handle
            run_id = "run_" + uuid.uuid4().hex[:16]
            run = {
                "id": run_id,
                "status": "running",
                "started_at": _now(),
                "finished_at": None,
                "counts": {"total": 0, "ok": 0, "skipped": 0, "failed": 0, "cancelled": 0},
                "items": [],
                "log_seq": 0,
                "fatal": "",
                "cancelled": False,
                "parallel_llm": bool(
                    config.get("_parallel_llm", config.get("parallel_llm", False))
                ),
                "destination": config.get("_destination", ""),
            }
            cancel = threading.Event()
            self._cancels[run_id] = cancel
            self._active_id = run_id
            self._runs[run_id] = run
            self.store.save_run(run)
            thread = threading.Thread(
                target=self._thread,
                args=(run, entries, config, provider, cancel),
                name=f"condensekit-batch-{run_id}",
                daemon=True,
            )
            thread.start()
            return self._public(run)

    def _thread(
        self,
        run: dict,
        entries: list[dict],
        config: dict,
        provider: ProviderSettings | None,
        cancel: threading.Event,
    ) -> None:
        try:
            self._execute(run, entries, config, provider, cancel)
        except Cancelled as exc:
            run["status"] = "cancelled"
            run["cancelled"] = True
            run["fatal"] = str(exc)
            run["finished_at"] = _now()
            for item in run.get("items", []):
                if item.get("status") in {"queued", "running"}:
                    item["status"] = "cancelled"
                    item["message"] = str(exc)
            run["counts"] = self._counts(run.get("items", []))
            self._publish(run)
        except Exception as exc:  # never leave the worker wedged
            run["status"] = "failed"
            run["fatal"] = f"Fatal run error: {exc}"
            run["finished_at"] = _now()
            _logger.error("Run @fatal FATAL %s", exc)
            self._publish(run)
        finally:
            self._release_active(run["id"])

    def _release_active(self, run_id: str) -> None:
        """Release the lease before publishing terminal state.

        That ordering lets a caller that just observed ``completed`` immediately
        start the next batch without racing a still-set active id.
        """
        with self._lock:
            if self._active_id != run_id:
                return
            self._active_id = None
            self._cancels.pop(run_id, None)
            if self._lock_handle is not None:
                try:
                    fcntl.flock(self._lock_handle.fileno(), fcntl.LOCK_UN)
                    self._lock_handle.close()
                except OSError:
                    pass
                self._lock_handle = None

    def cancel(self, run_id: str) -> dict | None:
        with self._lock:
            cancel = self._cancels.get(run_id)
            if cancel is not None:
                cancel.set()
            run = self._runs.get(run_id) or self.store.load_run(run_id)
            if run is None:
                raise CondenseError("Unknown run")
            run["cancelled"] = True
            return self._public(run)

    def _plan(self, entries: list[dict], run: dict, cancel: threading.Event | None = None) -> list[dict]:
        items: list[dict] = []
        research_source_count = sum(len(e.get("sources", [])) for e in entries)
        for entry in entries:
            for source in entry["sources"]:
                expansion = self._expand_source(entry, source, cancel)
                for expanded in expansion:
                    # A failed folder expansion is one reportable item, not one per target.
                    steps = ["error"] if expanded.get("_error") else self._steps_for(entry)
                    for step in steps:
                        item = {
                            "id": "wi_" + uuid.uuid4().hex[:12],
                            "entry_id": entry["id"],
                            "operation": entry["operation"],
                            "step": step,
                            "targets": entry.get("targets", []),
                            "analyze": bool(entry.get("analyze")),
                            "language": entry.get("language", "auto"),
                            "instructions": entry.get("instructions", ""),
                            "destination": entry.get("destination"),
                            "source": expanded,
                            "source_display": expanded.get("display") or expanded.get("path") or expanded.get("url") or expanded.get("ref") or "source",
                            "batched": research_source_count > 1,
                            "status": "queued",
                            "message": "",
                            "outputs": [],
                            "words": None,
                            "target_words": None,
                            "within_tolerance": None,
                            "attempts": None,
                            "chunks": None,
                            "suggestions": [],
                            "report_path": None,
                            "summary_excerpt": "",
                            "duplicate": False,
                        }
                        if expanded.get("_error"):
                            item["status"] = "error"
                            item["message"] = expanded["_error"]
                        items.append(item)
        seen: set[str] = set()
        for item in items:
            key = self._dedupe_key(item)
            if key in seen:
                item["duplicate"] = True
            seen.add(key)
        run["items"] = items
        run["counts"] = self._counts(items)
        return items

    def _expand_source(self, entry: dict, source: dict, cancel: threading.Event | None = None) -> list[dict]:
        kind = source["kind"]
        if kind == "file":
            path = Path(source["path"])
            return [{"kind": "file", "path": str(path), "display": path.name}]
        if kind == "folder":
            try:
                paths = scan_folder(Path(source["path"]), cancel=cancel)
            except Cancelled:
                raise
            except CondenseError as exc:
                return [{"kind": "folder", "path": source["path"], "display": Path(source["path"]).name, "_error": str(exc)}]
            _logger.info("Folder scan folder=%s files=%d", Path(source["path"]).name, len(paths))
            return [{"kind": "file", "path": str(p), "display": p.name} for p in paths]
        if kind == "url":
            return [{"kind": "url", "url": source["url"], "display": source["url"]}]
        if kind == "youtube":
            return [{"kind": "youtube", "ref": source["ref"], "display": source["ref"]}]
        raise ValidationError(f"Unsupported source kind: {kind}")

    @staticmethod
    def _steps_for(entry: dict) -> list[str]:
        op = entry["operation"]
        if op == "summarize":
            steps = list(entry.get("targets", []))
            if entry.get("analyze"):
                steps.append("analysis")
            return steps
        if op == "analyze":
            return ["analysis"]
        if op == "research":
            return ["research"]
        if op == "translate":
            return ["translate"]
        if op == "proofread":
            return ["proofread"]
        if op == "suggest":
            return ["suggest"]
        return []

    def _dedupe_key(self, item: dict) -> str:
        source = item["source"]
        if source["kind"] == "file":
            origin = "file:" + str(Path(source["path"]).resolve())
        elif source["kind"] == "url":
            origin = "url:" + source["url"].strip()
        elif source["kind"] == "youtube":
            origin = "youtube:" + source["ref"].strip()
        else:
            origin = f"{source['kind']}:{source.get('path') or source.get('url') or source.get('ref') or ''}"
        params = ""
        if item["operation"] == "translate":
            params = ":" + item.get("language", "auto")
        elif item["operation"] == "research":
            params = ":" + item.get("instructions", "")
        return f"{item['operation']}:{item['step']}:{origin}{params}"

    def _execute(self, run: dict, entries: list[dict], config: dict, provider: ProviderSettings | None, cancel: threading.Event) -> None:
        run_started = time.monotonic()
        items = self._plan(entries, run, cancel)
        operation_counts: dict[str, int] = {}
        for item in items:
            operation_counts[item["operation"]] = operation_counts.get(item["operation"], 0) + 1
        _logger.info(
            "Run %s START entries=%d items=%d operations=%s parallel_llm=%s",
            run["id"], len(entries), len(items),
            ",".join(f"{op}:{count}" for op, count in sorted(operation_counts.items())) or "-",
            bool(config.get("_parallel_llm", config.get("parallel_llm", False))),
        )
        self._publish(run)
        research_root = Path(config.get("_research_root") or research_dir())
        if config.get("_parallel_llm", config.get("parallel_llm", False)):
            halted = self._execute_parallel(run, items, config, provider, cancel, research_root)
        else:
            halted = self._execute_sequential(run, items, config, provider, cancel, research_root)

        counts = self._counts(run["items"])
        run["counts"] = counts
        run["finished_at"] = _now()
        if cancel.is_set():
            run["status"] = "cancelled"
        elif halted:
            run["status"] = "failed"
        elif any(i["status"] == "cancelled" for i in run["items"]):
            run["status"] = "cancelled"
        else:
            run["status"] = "completed"
        _logger.info(
            "Run %s @all %s succeeded=%d skipped=%d failed=%d cancelled=%d cancelled_flag=%s elapsed=%.2fs",
            run["id"], "OK" if run["status"] == "completed" else run["status"].upper(),
            counts["ok"], counts["skipped"], counts["failed"], counts["cancelled"], cancel.is_set(),
            time.monotonic() - run_started,
        )
        self._publish(run)

    def _execute_sequential(self, run: dict, items: list[dict], config: dict, provider: ProviderSettings | None, cancel: threading.Event, research_root: Path) -> bool:
        halted = False
        for index, item in enumerate(items):
            item["started_index"] = index
            if halted:
                if item["status"] == "queued":
                    item["status"] = "cancelled"
                    item["message"] = "Not run: run halted after authentication failure"
                continue
            if item["status"] == "error":
                _logger.error("%s ERROR %s", item["source_display"], item["message"])
                continue
            if cancel.is_set():
                item["status"] = "cancelled"
                item["message"] = "Cancelled before step"
                _logger.info("%s @%s CANCELLED", item["source_display"], item["step"])
                continue
            if item["duplicate"]:
                item["status"] = "skipped"
                item["message"] = "Duplicate work already planned earlier in this run"
                _logger.info("%s @%s SKIPPED duplicate run item", item["source_display"], item["step"])
                continue
            item["status"] = "running"
            self._publish(run)
            item_started = time.monotonic()
            _logger.info(
                "Run %s %s @%s START operation=%s entry=%s",
                run["id"], item["source_display"], item["step"], item["operation"], item.get("entry_id", ""),
            )
            auth_exc = self._run_claimed_item(item, config, provider, cancel, research_root)
            _logger.info(
                "Run %s %s @%s finished status=%s elapsed=%.2fs",
                run["id"], item["source_display"], item["step"], item["status"], time.monotonic() - item_started,
            )
            if auth_exc is not None:
                halted = True
                run["fatal"] = f"Authentication failure halted the run: {auth_exc}"
            run["counts"] = self._counts(run["items"])
            self._publish(run)
        return halted

    def _run_claimed_item(self, item: dict, config: dict, provider: ProviderSettings | None, cancel: threading.Event, research_root: Path) -> ModelAuthError | None:
        try:
            self._run_item(item, config, provider, cancel, research_root)
            if item["status"] == "running":
                item["status"] = "ok"
        except Cancelled as exc:
            item["status"] = "cancelled"
            item["message"] = str(exc)
            _logger.info("%s @%s CANCELLED", item["source_display"], item["step"])
        except ModelAuthError as exc:
            item["status"] = "error"
            item["message"] = str(exc)
            _logger.error("%s @%s ERROR %s", item["source_display"], item["step"], exc)
            return exc
        except OutputExists as exc:
            item["status"] = "skipped"
            item["message"] = f"Output already exists: {exc}"
            _logger.info("%s @%s SKIPPED %s", item["source_display"], item["step"], item["message"])
        except CondenseError as exc:
            item["status"] = "error"
            item["message"] = str(exc)
            _logger.error("%s @%s ERROR %s", item["source_display"], item["step"], exc)
        except Exception as exc:  # isolate unexpected parser/library failures
            item["status"] = "error"
            item["message"] = f"Unexpected {type(exc).__name__}: {exc}"
            _logger.error("%s @%s ERROR %s", item["source_display"], item["step"], item["message"])
        return None

    @staticmethod
    def _parallel_group_key(item: dict) -> str:
        """Group items that share a source/output target so they serialize safely."""
        source = item["source"]
        kind = source["kind"]
        destination = item.get("destination") or ""
        if kind == "file":
            path = Path(source["path"])
            folder = destination or str(path.parent)
            return f"file:{folder}:{path.stem}"
        if kind == "url":
            return f"url:{destination}:{source['url'].strip()}"
        if kind == "youtube":
            return f"youtube:{destination}:{source['ref'].strip()}"
        origin = source.get("path") or source.get("url") or source.get("ref") or ""
        return f"{kind}:{destination}:{origin}"

    def _execute_parallel(self, run: dict, items: list[dict], config: dict, provider: ProviderSettings | None, cancel: threading.Event, research_root: Path) -> bool:
        state_lock = threading.RLock()
        halt_event = threading.Event()
        halt_state = {"halted": False}
        cond = threading.Condition()
        pending: list[int] = []
        in_flight: set[str] = set()
        for index, item in enumerate(items):
            item["started_index"] = index
            if item["status"] == "error":
                _logger.error("%s ERROR %s", item["source_display"], item["message"])
                continue
            if item["duplicate"]:
                item["status"] = "skipped"
                item["message"] = "Duplicate work already planned earlier in this run"
                _logger.info("%s @%s SKIPPED duplicate run item", item["source_display"], item["step"])
                continue
            if cancel.is_set():
                item["status"] = "cancelled"
                item["message"] = "Cancelled before step"
                _logger.info("%s @%s CANCELLED", item["source_display"], item["step"])
                continue
            pending.append(index)
        with state_lock:
            run["counts"] = self._counts(run["items"])
        self._publish(run)
        if not pending:
            return False

        def claim() -> tuple[int, str] | None:
            with cond:
                while True:
                    if not pending:
                        return None
                    for pos, idx in enumerate(pending):
                        key = self._parallel_group_key(items[idx])
                        if key not in in_flight:
                            del pending[pos]
                            in_flight.add(key)
                            return idx, key
                    cond.wait(timeout=_PARALLEL_WAIT_SLICE)

        def worker() -> None:
            while True:
                claimed = claim()
                if claimed is None:
                    return
                idx, key = claimed
                item = items[idx]
                try:
                    if halt_event.is_set():
                        message = "Not run: run halted after authentication failure"
                        with state_lock:
                            item["status"] = "cancelled"
                            item["message"] = message
                            run["counts"] = self._counts(run["items"])
                            self._publish(run)
                        _logger.info("%s @%s CANCELLED", item["source_display"], item["step"])
                        continue
                    if cancel.is_set():
                        message = "Cancelled before step"
                        with state_lock:
                            item["status"] = "cancelled"
                            item["message"] = message
                            run["counts"] = self._counts(run["items"])
                            self._publish(run)
                        _logger.info("%s @%s CANCELLED", item["source_display"], item["step"])
                        continue
                    with state_lock:
                        item["status"] = "running"
                        self._publish(run)
                    item_started = time.monotonic()
                    _logger.info(
                        "Run %s %s @%s START operation=%s entry=%s",
                        run["id"], item["source_display"], item["step"], item["operation"], item.get("entry_id", ""),
                    )
                    working = copy.deepcopy(item)
                    auth_exc = self._run_claimed_item(working, config, provider, cancel, research_root)
                    _logger.info(
                        "Run %s %s @%s finished status=%s elapsed=%.2fs",
                        run["id"], working["source_display"], working["step"], working["status"],
                        time.monotonic() - item_started,
                    )
                    with state_lock:
                        item.clear()
                        item.update(working)
                        if auth_exc is not None:
                            halt_event.set()
                            if not halt_state["halted"]:
                                halt_state["halted"] = True
                                run["fatal"] = f"Authentication failure halted the run: {auth_exc}"
                        run["counts"] = self._counts(run["items"])
                        self._publish(run)
                finally:
                    with cond:
                        in_flight.discard(key)
                        cond.notify_all()

        worker_count = min(PARALLEL_LLM_WORKERS, len(pending))
        with ThreadPoolExecutor(
            max_workers=worker_count,
            thread_name_prefix=f"condensekit-{run['id']}",
        ) as pool:
            futures = [pool.submit(worker) for _ in range(worker_count)]
            for future in futures:
                future.result()
        return bool(halt_state["halted"])

    def _folder_for(self, item: dict, source_folder: Path | None = None) -> Path:
        destination = item.get("destination")
        if destination:
            return Path(destination)
        if source_folder is not None:
            return source_folder
        raise ValidationError("This operation needs a destination folder")

    def _check_existing_file_step(self, item: dict) -> Path | None:
        """Skip obvious existing file outputs before extraction/model work."""
        source = item["source"]
        if source["kind"] != "file":
            return None
        path = Path(source["path"])
        folder = Path(item["destination"]) if item.get("destination") else path.parent
        stem = path.stem
        step = item["step"]
        if item["operation"] == "summarize" and step != "analysis":
            candidate = file_output(folder, stem, step)
        elif step == "analysis":
            candidate = analysis_output(folder, stem)
        elif item["operation"] == "proofread":
            candidate = transform_output(folder, stem, "proofread")
        elif item["operation"] == "translate" and item.get("language") in {"en", "de"}:
            candidate = transform_output(folder, stem, "translate", item["language"])
        else:
            return None
        if candidate.exists():
            item["outputs"] = [str(candidate)]
            return candidate
        return None

    def _prepare(self, item: dict, config: dict, cancel: threading.Event) -> PreparedSource:
        source = item["source"]
        kind = source["kind"]
        if kind == "file":
            path = Path(source["path"])
            folder = Path(item["destination"]) if item.get("destination") else path.parent
            if not folder.is_dir():
                raise ValidationError(f"Destination folder does not exist: {folder}")
            text, extracted_kind = extract_file(path)
            return PreparedSource(
                kind="file", display=path.name, stem=path.stem, text=text,
                source_kind_for_count=extracted_kind, folder=folder, source_path=path,
            )
        folder_value = item.get("destination")
        if not folder_value:
            raise ValidationError("This source needs a destination folder")
        folder = Path(folder_value)
        if not folder.is_dir():
            raise ValidationError(f"Destination folder does not exist: {folder}")
        if kind == "url":
            page = fetch_web(source["url"], exa_api_key=config.get("exa_api_key", ""), cancel=cancel)
            fallback = re.sub(r"[^a-zA-Z0-9.-]+", "-", source["url"].split("://", 1)[-1].split("/", 1)[0]).strip("-") or "web"
            capture, text, _reused = capture_text(folder, fallback, page.title, page.text, cancel=cancel)
            return PreparedSource(
                kind="capture", display=capture.name, stem=capture.stem, text=text,
                source_kind_for_count="text", folder=folder, source_path=capture,
            )
        if kind == "youtube":
            result = fetch_youtube(source["ref"], folder, cancel=cancel)
            return PreparedSource(
                kind="capture", display=result.capture_path.name, stem=result.capture_path.stem,
                text=result.text, source_kind_for_count="text", folder=folder,
                source_path=result.capture_path,
            )
        raise ValidationError(f"Unsupported source kind: {kind}")

    def _run_item(self, item: dict, config: dict, provider: ProviderSettings | None, cancel: threading.Event, research_root: Path) -> None:
        operation = item["operation"]
        step = item["step"]

        if step == "analysis":
            self._run_analysis(item, config, cancel, research_root)
            return

        existing = self._check_existing_file_step(item)
        if existing is not None:
            item["status"] = "skipped"
            item["message"] = "Output already exists"
            _logger.info("%s @%s SKIPPED existing %s", item["source_display"], step, existing)
            return

        prepared = self._prepare(item, config, cancel)
        item["source_display"] = prepared.display
        _logger.info("%s source ready kind=%s chars=%d", prepared.display, prepared.source_kind_for_count, len(prepared.text))

        if operation == "summarize":
            if provider is None:
                raise ValidationError("No provider API key configured")
            results = summarize(
                prepared.text, prepared.source_kind_for_count, [step], provider,
                context_window_tokens=config["context_window_tokens"],
                tolerance_pct=config["ratio_tolerance_pct"],
                max_retries=config["max_ratio_retries"],
                cancel=cancel,
            )
            summary_result = results[0]
            path = write_new(file_output(prepared.folder, prepared.stem, step), summary_result.content)
            item.update(
                outputs=[str(path)], words=summary_result.actual_words, target_words=summary_result.target_words,
                within_tolerance=summary_result.within_tolerance, attempts=summary_result.attempts, chunks=summary_result.chunks,
            )
            warning = "" if summary_result.within_tolerance else f" OFF_TARGET target={summary_result.target_words}"
            _logger.info(
                "%s @%s OK words=%d target=%d attempts=%d%s",
                prepared.display, step, summary_result.actual_words, summary_result.target_words, summary_result.attempts, warning,
            )
            return

        if operation in {"translate", "proofread"}:
            if provider is None:
                raise ValidationError("No provider API key configured")
            if operation == "translate":
                target = item.get("language", "auto")
                output_lang = auto_translation_target(prepared.text) if target == "auto" else target
                candidate = transform_output(prepared.folder, prepared.stem, "translate", output_lang)
                if candidate.exists():
                    item.update(status="skipped", outputs=[str(candidate)], message="Output already exists")
                    _logger.info("%s @%s SKIPPED existing %s", prepared.display, step, candidate)
                    return
                transform_result = translate(
                    prepared.text, target, provider,
                    context_window_tokens=config["context_window_tokens"], cancel=cancel,
                )
                content = transform_result.content
            else:
                candidate = transform_output(prepared.folder, prepared.stem, "proofread")
                if candidate.exists():
                    item.update(status="skipped", outputs=[str(candidate)], message="Output already exists")
                    _logger.info("%s @%s SKIPPED existing %s", prepared.display, step, candidate)
                    return
                transform_result = proofread(
                    prepared.text, provider,
                    context_window_tokens=config["context_window_tokens"], cancel=cancel,
                )
                content = transform_result.content
            content = content if content.endswith("\n") else content + "\n"
            suffix = transform_result.direction.split("→")[-1] if operation == "translate" else None
            path = write_new(transform_output(prepared.folder, prepared.stem, operation, suffix), content)
            item["outputs"] = [str(path)]
            item.update(words=transform_result.words_out, target_words=transform_result.words_in, chunks=transform_result.chunks)
            _logger.info("%s @%s OK %s words=%d→%d", prepared.display, step, transform_result.direction, transform_result.words_in, transform_result.words_out)
            return

        if operation == "suggest":
            if provider is None:
                raise ValidationError("No provider API key configured")
            questions = suggest_topics(prepared.text, provider, cancel=cancel)
            item["suggestions"] = questions
            _logger.info("%s @%s OK suggestions=%d", prepared.display, step, len(questions))
            return

        if operation == "research":
            self._run_research(item, prepared, config, cancel, research_root)
            return

        raise ValidationError(f"Unsupported operation: {operation}")

    def _materialize_source_for_delegate(self, prepared: PreparedSource) -> tuple[Path, str]:
        if prepared.source_path is not None:
            return prepared.source_path, prepared.kind
        raise HermesRunError("A delegated run needs a materialized source file")

    def _run_analysis(self, item: dict, config: dict, cancel: threading.Event, research_root: Path) -> None:
        prepared = self._prepare(item, config, cancel)
        item["source_display"] = prepared.display
        _logger.info("%s source ready kind=%s chars=%d", prepared.display, prepared.source_kind_for_count, len(prepared.text))
        copy_path = analysis_output(prepared.folder, prepared.stem)
        if copy_path.exists():
            item.update(status="skipped", outputs=[str(copy_path)], message="Analysis copy already exists")
            _logger.info("%s @analysis SKIPPED existing %s", prepared.display, copy_path)
            return
        source_path, source_kind = self._materialize_source_for_delegate(prepared)
        base_slug = kebab_slug(prepared.stem, fallback="source") + "-analysis"
        tree, report_path, copy_path = self._allocate_analysis(base_slug, research_root, prepared.folder, prepared.stem)
        prompt = build_analysis_prompt(source_path=source_path, source_kind=source_kind, slug=tree.name, deliverable=report_path)
        result = run_hermes(
            command=config["hermes_command"], prompt=prompt, report_path=report_path,
            copy_to=copy_path, cancel=cancel, label=f"{prepared.display} @analysis",
            env=self.child_env() if self.child_env is not None else None,
        )
        if result.cancelled:
            raise Cancelled("Hermes analysis cancelled")
        if not result.success:
            raise HermesRunError(result.error)
        item.update(
            outputs=[str(result.output_path)], report_path=str(result.report_path),
            summary_excerpt=result.summary,
        )
        _logger.info(
            "%s @analysis OK copy=%s report=%s summary=%s",
            prepared.display, result.output_path, result.report_path, result.summary,
        )

    def _allocate_analysis(self, base_slug: str, research_root: Path, folder: Path, stem: str) -> tuple[Path, Path, Path]:
        copy_path = analysis_output(folder, stem)
        with self._research_lock:
            research_root.mkdir(parents=True, exist_ok=True)
            for n in range(1, 10_000):
                slug = base_slug if n == 1 else f"{base_slug}-{n}"
                tree = research_root / slug
                if tree.exists():
                    continue
                try:
                    tree.mkdir(mode=0o700)
                except FileExistsError:
                    continue
                return tree, tree / "08_report" / "report.md", copy_path
        raise HermesRunError("Unable to allocate analysis run directory")

    def _allocate_research(self, base_slug: str, research_root: Path, folder: Path) -> tuple[str, Path, Path]:
        with self._research_lock:
            research_root.mkdir(parents=True, exist_ok=True)
            for n in range(1, 10_000):
                slug = base_slug if n == 1 else f"{base_slug}-{n}"
                tree = research_root / slug
                copy_path = research_output(folder, slug)
                if tree.exists() or copy_path.exists():
                    continue
                try:
                    tree.mkdir(mode=0o700)
                except FileExistsError:
                    continue
                return slug, tree, copy_path
        raise HermesRunError("Unable to allocate a unique research slug")

    def _run_research(self, item: dict, prepared: PreparedSource, config: dict, cancel: threading.Event, research_root: Path) -> None:
        source_path, source_kind = self._materialize_source_for_delegate(prepared)
        base_slug = research_slug(item["instructions"], prepared.stem, batched=bool(item.get("batched")))
        slug, tree, copy_path = self._allocate_research(base_slug, research_root, prepared.folder)
        report_path = tree / "08_report" / "report.md"
        prompt = build_research_prompt(
            source_path=source_path, source_kind=source_kind, slug=slug,
            deliverable=report_path, instructions=item["instructions"],
        )
        result = run_hermes(
            command=config["hermes_command"], prompt=prompt, report_path=report_path,
            copy_to=copy_path, cancel=cancel, label=f"{prepared.display} @research",
            env=self.child_env() if self.child_env is not None else None,
        )
        if result.cancelled:
            raise Cancelled("Hermes research cancelled")
        if not result.success:
            raise HermesRunError(result.error)
        item.update(
            outputs=[str(result.output_path)], report_path=str(result.report_path),
            summary_excerpt=result.summary,
        )
        _logger.info(
            "%s @research OK copy=%s report=%s summary=%s",
            prepared.display, result.output_path, result.report_path, result.summary,
        )


_ = (os, extract_report_summary, research_output, is_source_name, capture_output)
