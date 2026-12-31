"""Composition root connecting settings, batch, text tools and logging."""

from __future__ import annotations

import copy
import logging
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from . import __version__
from .batch_store import BatchStore
from .config import DEFAULTS, ConfigStore, validate_config
from .errors import BusyError, CondenseError, ConfigError, ValidationError
from .hermes_delegate import APPROVAL_BYPASS_ENV, fallback_child_env, minimal_profile_env
from .llm import ProviderSettings
from .logging_setup import configure_logging, current_seq, recent_logs
from .paths import config_path, data_dir, ensure_private_dir
from .runner import BatchRunner
from .text_tools import TextTransformManager

MODEL_OPERATIONS = {"translate", "proofread", "suggest"}

_logger = logging.getLogger("condensekit")


def _mask(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 4:
        return "••••"
    return "••••" + value[-4:]


class Service:
    def __init__(self, services: Any, *, legacy_config_path: Path | None = None) -> None:
        self.services = services
        self.settings = services.settings
        self.secrets = services.secrets
        self.events = getattr(services, "events", None)
        self.config_store = ConfigStore(
            self.settings,
            self.secrets,
            legacy_path=legacy_config_path if legacy_config_path is not None else config_path(),
        )
        self.config_error = ""
        try:
            self.config = self.config_store.load()
        except ConfigError as exc:
            # Do not silently overwrite a corrupt config; the UI offers an explicit reset.
            self.config_error = str(exc)
            self.config = validate_config(copy.deepcopy(DEFAULTS))
        configure_logging()
        data_root = data_dir()
        ensure_private_dir(data_root)
        self.batch_store = BatchStore(data_root / "batches")
        self.text_tools = TextTransformManager()
        self.text_tools.set_provider_factory(self.provider_snapshot)
        self.runner = BatchRunner(
            self.batch_store,
            self.config_store,
            on_change=self._broadcast,
            child_env=self._child_env,
        )
        _logger.info(
            "CondenseKit backend ready version=%s data_dir=%s active_provider=%s parallel_llm=%s config_error=%s",
            __version__, data_root, self.config.get("active_provider", ""),
            bool(self.config.get("parallel_llm")), bool(self.config_error),
        )

    def reload_config(self) -> None:
        self.config = self.config_store.load()

    def _require_config(self) -> None:
        if self.config_error:
            raise ConfigError("Configuration is unreadable; reset it in Settings to continue")

    def _broadcast(self, run: dict) -> None:
        if self.events is None:
            return
        try:
            self.events.emit(
                "batch.changed",
                {"run_id": run["id"], "status": run["status"], "counts": run["counts"]},
            )
        except Exception as exc:
            _logger.warning("Could not emit batch.changed event: %s", exc)

    def _child_env(self) -> dict[str, str]:
        process_env = getattr(self.services, "process_env", None)
        if callable(process_env):
            try:
                env = process_env(())
                if isinstance(env, dict):
                    clean = {str(k): str(v) for k, v in env.items()}
                    for name in APPROVAL_BYPASS_ENV:
                        clean.pop(name, None)
                    return clean
                _logger.warning("Hermes process_env did not return an environment mapping")
            except Exception as exc:
                _logger.warning("Could not build Hermes child environment via process_env: %s", exc)
        profile_home = getattr(self.services, "profile_home", None)
        if profile_home is not None:
            try:
                return minimal_profile_env(profile_home)
            except Exception as exc:
                _logger.warning("Could not build Hermes child environment from profile_home: %s", exc)
        return fallback_child_env()

    def _host_model_route(self) -> dict[str, str]:
        models = getattr(self.services, "models", None)
        if models is None:
            return {}
        try:
            route = models.route()
        except Exception as exc:
            _logger.debug("Could not read Hermes main model route: %s", exc)
            return {}
        return {
            "provider": str(getattr(route, "provider", "") or ""),
            "model": str(getattr(route, "model", "") or ""),
            "url": str(getattr(route, "url", "") or getattr(route, "base_url", "") or ""),
        }

    def _host_model_info(self) -> dict[str, Any]:
        llm = getattr(self.services, "llm", None)
        route = self._host_model_route() if llm is not None else {}
        provider = route.get("provider", "")
        model = route.get("model", "")
        url = route.get("url", "")
        provider_key = provider.strip().lower().replace("_", "-")
        parsed = urlparse(url)
        host = (parsed.hostname or "").lower()
        route_path = (parsed.path or "").lower()
        if provider_key == "opencode-go" or (
            (host == "opencode.ai" or host.endswith(".opencode.ai"))
            and ("/zen/go" in route_path or "/inference/go" in route_path)
        ):
            provider_id, label = "opencode_go", "OpenCode Go"
        elif "opencode-zen" in provider_key or (
            (host == "opencode.ai" or host.endswith(".opencode.ai")) and "/zen" in route_path
        ):
            provider_id, label = "opencode_zen", "OpenCode Zen"
        elif provider_key == "openrouter" or host == "openrouter.ai" or host.endswith(".openrouter.ai"):
            provider_id, label = "openrouter", "OpenRouter"
        elif provider_key == "custom":
            provider_id, label = "custom", "Custom model provider"
        elif provider:
            provider_id, label = provider_key, provider
        else:
            provider_id, label = "hermes", "Hermes model provider"
        return {
            "available": llm is not None,
            "label": label,
            "provider_id": provider_id,
            "provider": provider,
            "model": model,
        }

    def _host_complete_callable(self):
        llm = getattr(self.services, "llm", None)
        if llm is None:
            return None

        def complete(system: str, user: str, timeout: float) -> str:
            return str(
                llm.complete(
                    [
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                    temperature=0.2,
                    timeout=timeout,
                    purpose="condensekit",
                )
            )

        return complete

    def provider_settings(self, config: dict) -> ProviderSettings | None:
        provider_id = config["active_provider"]
        profile = config["providers"][provider_id]
        if profile.get("api_key"):
            return ProviderSettings(
                provider_id=provider_id,
                base_url=profile["base_url"],
                api_key=profile["api_key"],
                model_id=profile["model_id"],
                timeout_sec=config["request_timeout_sec"],
            )
        host_complete = self._host_complete_callable()
        if host_complete is not None:
            return ProviderSettings(
                provider_id="hermes",
                base_url="",
                api_key="",
                model_id="hermes",
                timeout_sec=config["request_timeout_sec"],
                host_complete=host_complete,
            )
        return None

    def provider_snapshot(self) -> tuple[ProviderSettings, int]:
        self._require_config()
        config = self.config_store.load()
        provider = self.provider_settings(config)
        if provider is None:
            raise ValidationError("No API key configured for the active provider")
        return provider, config["context_window_tokens"]

    def public_config(self) -> dict:
        config = copy.deepcopy(self.config if self.config_error else self.config_store.load())
        exa = config.pop("exa_api_key", "")
        config["exa_api_key_present"] = bool(exa)
        config["exa_api_key_masked"] = _mask(exa)
        active_profile = None
        for pid, profile in config["providers"].items():
            key = profile.pop("api_key", "")
            profile["api_key_present"] = bool(key)
            profile["api_key_masked"] = _mask(key)
            if pid == config["active_provider"]:
                active_profile = profile
        config["model_id"] = config["providers"][config["active_provider"]]["model_id"]
        host_model = self._host_model_info()
        config["host_model"] = host_model
        override_active = bool(active_profile is not None and active_profile["api_key_present"])
        using_host = bool(host_model["available"] and not override_active)
        config["using_host_model"] = using_host
        if override_active and active_profile is not None:
            config["effective_provider"] = {
                "source": "condensekit",
                "provider_id": config["active_provider"],
                "label": active_profile.get("label") or config["active_provider"],
                "model": active_profile.get("model_id", ""),
            }
        elif using_host:
            config["effective_provider"] = {
                "source": "hermes",
                "provider_id": host_model.get("provider_id", "hermes"),
                "label": host_model.get("label") or "Hermes model provider",
                "model": host_model.get("model", ""),
            }
        else:
            config["effective_provider"] = {
                "source": "none",
                "provider_id": "",
                "label": "No inference provider configured",
                "model": "",
            }
        config["config_error"] = self.config_error
        return config

    def update_settings(self, body: dict) -> dict:
        self._require_config()
        if not isinstance(body, dict):
            raise ValidationError("Settings body must be an object")
        changes: dict[str, Any] = {}
        for key in (
            "active_provider", "last_folder", "last_ratios", "ratio_tolerance_pct",
            "max_ratio_retries", "context_window_tokens", "request_timeout_sec",
            "parallel_llm", "last_youtube_url", "last_words_target", "last_web_url",
            "hermes_command",
        ):
            if key in body:
                changes[key] = body[key]
        providers = body.get("providers")
        if isinstance(providers, dict):
            patch: dict[str, Any] = {}
            for pid, fields in providers.items():
                if not isinstance(fields, dict):
                    raise ValidationError("Provider settings must be objects")
                clean: dict[str, Any] = {}
                for key in ("label", "base_url", "model_id"):
                    if key in fields:
                        clean[key] = fields[key]
                if isinstance(fields.get("api_key"), str) and fields["api_key"] != "":
                    clean["api_key"] = fields["api_key"]
                if fields.get("clear_api_key"):
                    clean["api_key"] = ""
                patch[pid] = clean
            changes["providers"] = patch
        if "exa_api_key" in body and isinstance(body["exa_api_key"], str) and body["exa_api_key"] != "":
            changes["exa_api_key"] = body["exa_api_key"]
        if body.get("clear_exa_api_key"):
            changes["exa_api_key"] = ""
        updated = self.config_store.update(changes)
        self.config = updated
        _logger.info("Settings updated fields=%s", ",".join(sorted(changes)) or "-")
        return self.public_config()

    def assert_idle(self) -> None:
        active_id = self.runner.active_id
        if active_id is None:
            return
        active = self.runner.run(active_id)
        # A terminal run may still be waiting for its worker's final cleanup. It is
        # no longer allowed to mutate the batch or consume shared outputs.
        if active is not None and active.get("status") == "running":
            raise BusyError("A run is already in progress. Wait for it or cancel it before starting another.")

    def start_batch(
        self,
        parallel_llm: bool | None = None,
        entry_ids: list[str] | None = None,
    ) -> dict:
        self._require_config()
        self.assert_idle()
        self.assert_idle_quick_conflict()
        if parallel_llm is not None and not isinstance(parallel_llm, bool):
            raise ValidationError("parallel_llm must be a boolean")
        if entry_ids is not None and (
            not isinstance(entry_ids, list)
            or not entry_ids
            or not all(isinstance(entry_id, str) and entry_id for entry_id in entry_ids)
        ):
            raise ValidationError("Select at least one valid task to run")
        config = self.config_store.load()
        snapshot = self.batch_store.snapshot()
        entries = snapshot["entries"]
        if entry_ids is not None:
            by_id = {entry["id"]: entry for entry in entries}
            missing = [entry_id for entry_id in entry_ids if entry_id not in by_id]
            if missing:
                raise ValidationError(f"Unknown task: {missing[0]}")
            requested = set(entry_ids)
            entries = [entry for entry in entries if entry["id"] in requested]
        if not entries:
            raise ValidationError("There are no tasks to run")
        needs_model = False
        for entry in entries:
            op = entry["operation"]
            if op in MODEL_OPERATIONS:
                needs_model = True
            elif op == "summarize" and entry.get("targets"):
                needs_model = True
        provider = self.provider_settings(config)
        if needs_model and provider is None:
            raise ValidationError("Configure an API key for the active provider before this run")
        runtime = copy.deepcopy(config)
        runtime["_parallel_llm"] = bool(
            config.get("parallel_llm", False) if parallel_llm is None else parallel_llm
        )
        destination = str(next((e.get("destination") for e in entries if e.get("destination")), ""))
        if destination and not Path(destination).is_dir():
            raise ValidationError(f"Destination folder does not exist: {destination}")
        if destination:
            runtime["_destination"] = destination
        _logger.info(
            "Batch run requested tasks=%d queue_total=%d selected_only=%s parallel_llm=%s",
            len(entries), len(snapshot["entries"]), entry_ids is not None, runtime["_parallel_llm"],
        )
        return self.runner.start(entries, runtime, provider)

    def assert_idle_quick_conflict(self) -> None:
        """Batch and text-tool lanes are independent; this hook documents that choice."""

    def cancel_batch(self, run_id: str) -> dict:
        run = self.runner.cancel(run_id)
        if run is None:
            raise CondenseError("Unknown run")
        _logger.info("Cancellation requested run=%s", run_id)
        return run

    def add_entries(self, body: dict) -> dict:
        items = body.get("entries") if "entries" in body else [body.get("entry", body)]
        if not isinstance(items, list) or not items:
            raise ValidationError("No tasks supplied")
        added = []
        for entry in items:
            clean, batch = self.batch_store.add(entry)
            added.append(clean)
        return {"added": added, "batch": self.batch_store.snapshot()}

    def retry_failed(self, run_id: str) -> dict:
        self.assert_idle()
        run = self.runner.run(run_id)
        if run is None:
            raise CondenseError("Unknown run")
        failed = [i for i in run["items"] if i["status"] == "error"]
        if not failed:
            raise ValidationError("This run has no failed items")
        entries = []
        for item in failed:
            source = item["source"]
            kind = source.get("kind")
            if kind == "file":
                clean_source = {"kind": "file", "path": source["path"]}
            elif kind == "folder":
                clean_source = {"kind": "folder", "path": source["path"]}
            elif kind == "url":
                clean_source = {"kind": "url", "url": source["url"]}
            elif kind == "youtube":
                clean_source = {"kind": "youtube", "ref": source["ref"]}
            else:
                raise ValidationError("This failed item uses a source kind that is no longer supported")
            operation = item["operation"]
            step = item["step"]
            entry = {
                "operation": operation,
                "sources": [clean_source],
                "destination": item.get("destination"),
                "language": item.get("language", "auto"),
                "instructions": item.get("instructions", ""),
            }
            if operation == "summarize":
                entry["targets"] = [step] if step != "analysis" else []
                entry["analyze"] = step == "analysis"
            entries.append(entry)
        batch = self.batch_store.replace(entries)
        _logger.info("Retry failed requested run=%s requeued=%d", run_id, len(entries))
        return {"batch": batch}

    def bootstrap(self) -> dict:
        run = self.runner.run(self.runner.active_id) if self.runner.active_id else self.runner.run(
            (self.batch_store.last_run() or {}).get("id", "")
        )
        return {
            "version": __version__,
            "settings": self.public_config(),
            "config_error": self.config_error,
            "batch": self.batch_store.snapshot(),
            "active_run": self.runner.run(self.runner.active_id) if self.runner.active_id else None,
            "last_run": run,
            "recent_runs": self.batch_store.list_runs(),
            "log_seq": current_seq(),
            "extensions": sorted([".txt", ".md", ".rst", ".html", ".htm", ".tex", ".org", ".adoc", ".pdf", ".docx", ".odt", ".rtf", ".epub", ".fb2"]),
            "server_time": time.time(),
        }

    def reset_settings(self) -> dict:
        self.config = self.config_store.reset()
        self.config_error = ""
        _logger.warning("Configuration reset to defaults")
        return self.public_config()

    def logs(self, after: int, limit: int) -> list[dict]:
        return recent_logs(after=max(0, after), limit=max(1, min(1000, limit)))


class ServiceRegistry:
    """One Service per Hermes profile/activation, bound to request-scoped Services."""

    def __init__(self, dashboard_services: Any) -> None:
        self._dashboard_services = dashboard_services
        self._services: dict[tuple[str, str, str], Service] = {}
        self._lock = threading.Lock()

    @staticmethod
    def _key(services: Any) -> tuple[str, str, str]:
        profile = getattr(services, "profile", "") or ""
        try:
            home = str(services.profile_home)
        except Exception:
            home = ""
        try:
            data = str(services.data_dir)
        except Exception:
            data = ""
        return (str(profile), home, data)

    @staticmethod
    def _alive(services: Any) -> bool:
        try:
            probe = getattr(services, "profile", None)
            if probe is not None and not callable(probe):
                return True
            settings = getattr(services, "settings", None)
            if settings is not None:
                settings.get("__condensekit_probe__")
            return True
        except Exception:
            return False

    def get(self) -> Service:
        bound = self._dashboard_services.services
        key = self._key(bound)
        with self._lock:
            service = self._services.get(key)
            if service is not None and not self._alive(service.services):
                service = None
            if service is None:
                service = Service(bound)
                self._services[key] = service
            return service
