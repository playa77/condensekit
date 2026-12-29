"""Validated, migrated and private on-disk configuration."""

from __future__ import annotations

import copy
import json
import os
import tempfile
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .errors import ConfigError, ValidationError
from .paths import config_path, ensure_private_dir
from .redaction import SECRETS

DEFAULT_PROVIDERS: dict[str, dict[str, str]] = {
    "openrouter": {
        "label": "OpenRouter",
        "base_url": "https://openrouter.ai/api/v1",
        "api_key": "",
        "model_id": "z-ai/glm-5.3-flash",
    },
    "opencode_go": {
        "label": "OpenCode Go",
        "base_url": "https://opencode.ai/inference/go/openai/v1",
        "api_key": "",
        "model_id": "glm-5.3-flash",
    },
}

LEGACY_OPENCODE_URLS = {
    "https://opencode.ai/zen/go/v1": "https://opencode.ai/inference/go/openai/v1",
    "https://opencode.ai/zen/v1": "https://opencode.ai/inference/go/openai/v1",
}

DEFAULTS: dict[str, Any] = {
    "schema_version": 2,
    "active_provider": "openrouter",
    "last_folder": "",
    "last_ratios": [10],
    "ratio_tolerance_pct": 15,
    "max_ratio_retries": 2,
    "context_window_tokens": 32000,
    "request_timeout_sec": 300,
    "last_youtube_url": "",
    "last_words_target": 0,
    "last_web_url": "",
    "exa_api_key": "",
    "hermes_command": "hermes",
    "providers": DEFAULT_PROVIDERS,
}


def _is_loopback(host: str) -> bool:
    return host in {"localhost", "127.0.0.1", "::1", "[::1]"}


def validate_base_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValidationError("Base URL must be an absolute http(s) URL")
    if parsed.scheme == "http" and not _is_loopback(parsed.hostname or ""):
        raise ValidationError("Plain HTTP is allowed only for localhost, 127.0.0.1 or ::1")


def validate_model(provider: str, model_id: str) -> None:
    if not isinstance(model_id, str) or not model_id.strip() or any(ch.isspace() for ch in model_id):
        raise ValidationError("Model identifier must be a non-empty string without whitespace")
    if provider == "openrouter" and ("/" not in model_id or model_id.startswith("/") or model_id.endswith("/")):
        raise ValidationError("OpenRouter model identifiers must be vendor-prefixed with a slash")
    if provider == "opencode_go" and "/" in model_id:
        raise ValidationError("OpenCode Go model identifiers must be bare")


def _int_setting(data: dict[str, Any], key: str, lo: int, hi: int) -> None:
    value = data.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or not lo <= value <= hi:
        raise ValidationError(f"{key} must be an integer from {lo} to {hi}")


def validate_config(data: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(data, dict):
        raise ValidationError("Configuration must be a JSON object")
    merged = copy.deepcopy(DEFAULTS)
    merged.update({k: copy.deepcopy(v) for k, v in data.items() if k != "providers"})
    providers = copy.deepcopy(DEFAULT_PROVIDERS)
    supplied = data.get("providers", {})
    if not isinstance(supplied, dict):
        raise ValidationError("providers must be an object")
    for key, value in supplied.items():
        if key not in providers or not isinstance(value, dict):
            raise ValidationError(f"Unknown or invalid provider entry: {key}")
        providers[key].update(value)
    merged["providers"] = providers
    merged["schema_version"] = 2
    if merged.get("active_provider") not in providers:
        raise ValidationError("active_provider must be openrouter or opencode_go")
    ratios = merged.get("last_ratios")
    if not isinstance(ratios, list) or any(isinstance(r, bool) or r not in (5, 10, 20) for r in ratios):
        raise ValidationError("last_ratios must contain only 5, 10 and 20")
    merged["last_ratios"] = sorted(set(ratios))
    _int_setting(merged, "ratio_tolerance_pct", 5, 50)
    _int_setting(merged, "max_ratio_retries", 0, 5)
    _int_setting(merged, "context_window_tokens", 4096, 1_000_000)
    _int_setting(merged, "request_timeout_sec", 10, 600)
    words = merged.get("last_words_target", 0)
    if isinstance(words, bool) or not isinstance(words, int) or not (words == 0 or 20 <= words <= 10_000):
        raise ValidationError("last_words_target must be 0 or 20 to 10000")
    for key in ("last_folder", "last_youtube_url", "last_web_url", "exa_api_key"):
        if not isinstance(merged.get(key), str):
            raise ValidationError(f"{key} must be a string")
    command = merged.get("hermes_command")
    if not isinstance(command, str) or not command.strip():
        raise ValidationError("Hermes command must be a non-empty string")
    for pid, profile in providers.items():
        if not isinstance(profile.get("label"), str) or not profile["label"].strip():
            raise ValidationError(f"Provider {pid} needs a label")
        if not isinstance(profile.get("base_url"), str):
            raise ValidationError(f"Provider {pid} needs a base URL")
        validate_base_url(profile["base_url"])
        if not isinstance(profile.get("api_key"), str):
            raise ValidationError(f"Provider {pid} API key must be a string")
        validate_model(pid, profile.get("model_id", ""))
    merged["model_id"] = providers[merged["active_provider"]]["model_id"]
    return merged


def migrate_config(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise ConfigError("Configuration is not a JSON object")
    data = copy.deepcopy(raw)
    version = data.get("schema_version", 1)
    if version not in (1, 2):
        raise ConfigError(f"Unsupported configuration schema version: {version}")
    if version == 1:
        if "last_ratio" in data and "last_ratios" not in data:
            r = data.pop("last_ratio")
            data["last_ratios"] = [r] if isinstance(r, int) else [10]
        # Legacy single-model configurations used one flat model/base/key pair.
        if "model_id" in data or "base_url" in data or "api_key" in data:
            active = data.get("active_provider", "openrouter")
            providers = copy.deepcopy(data.get("providers", {}))
            slot = providers.setdefault(active, copy.deepcopy(DEFAULT_PROVIDERS.get(active, DEFAULT_PROVIDERS["openrouter"])))
            for source, target in (("model_id", "model_id"), ("base_url", "base_url"), ("api_key", "api_key")):
                old = data.pop(source, None)
                if old is not None and not slot.get(target):
                    slot[target] = old
            providers[active] = slot
            data["providers"] = providers
        data["schema_version"] = 2
    providers = data.get("providers")
    if isinstance(providers, dict) and isinstance(providers.get("opencode_go"), dict):
        url = providers["opencode_go"].get("base_url")
        if url in LEGACY_OPENCODE_URLS:
            providers["opencode_go"]["base_url"] = LEGACY_OPENCODE_URLS[url]
    try:
        validated = validate_config(data)
    except ValidationError as exc:
        raise ConfigError(str(exc)) from exc
    return validated


@dataclass
class ConfigStore:
    path: Path = field(default_factory=config_path)
    _data: dict[str, Any] | None = None
    _lock: threading.RLock = field(default_factory=threading.RLock, repr=False)

    def load(self) -> dict[str, Any]:
        with self._lock:
            if self._data is not None:
                return copy.deepcopy(self._data)
            if not self.path.exists():
                data = validate_config(copy.deepcopy(DEFAULTS))
                self.path.parent.mkdir(parents=True, exist_ok=True)
                ensure_private_dir(self.path.parent)
                os.chmod(self.path.parent, 0o700)
                self._write(data)
                self._data = data
                self._register_secrets(data)
                return copy.deepcopy(data)
            try:
                raw = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, ValueError) as exc:
                raise ConfigError(f"Cannot read configuration at {self.path}: {exc}") from exc
            data = migrate_config(raw)
            # Repair permissions on pre-existing or copied-in configuration files.
            try:
                ensure_private_dir(self.path.parent)
                os.chmod(self.path, 0o600)
            except OSError:
                pass
            self._data = data
            self._register_secrets(data)
            return copy.deepcopy(data)

    def _register_secrets(self, data: dict[str, Any]) -> None:
        SECRETS.add(data.get("exa_api_key"))
        for profile in data.get("providers", {}).values():
            SECRETS.add(profile.get("api_key"))

    def _write(self, data: dict[str, Any]) -> None:
        payload = json.dumps(data, indent=2, ensure_ascii=False).encode("utf-8") + b"\n"
        fd, tmp = tempfile.mkstemp(prefix=".config.", suffix=".tmp", dir=str(self.path.parent))
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp, self.path)
        except Exception:
            try:
                os.unlink(tmp)
            except OSError:
                pass
            raise
        try:
            os.chmod(self.path, 0o600)
        except OSError:  # pragma: no cover
            pass

    def save(self, data: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            try:
                validated = validate_config(data)
            except ValidationError as exc:
                raise ConfigError(str(exc)) from exc
            ensure_private_dir(self.path.parent)
            self._write(validated)
            self._data = validated
            self._register_secrets(validated)
            return copy.deepcopy(validated)

    def update(self, changes: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            data = self.load()
            providers = data.get("providers", {})
            incoming = changes.get("providers", {})
            if not isinstance(incoming, dict):
                raise ConfigError("providers must be an object")
            for pid, patch in incoming.items():
                if pid not in providers or not isinstance(patch, dict):
                    raise ConfigError(f"Unknown or invalid provider entry: {pid}")
                for key in ("label", "base_url", "api_key", "model_id"):
                    if key in patch:
                        providers[pid][key] = patch[key]
            for key, value in changes.items():
                if key == "providers" or key == "schema_version":
                    continue
                if key in DEFAULTS:
                    data[key] = value
            return self.save(data)

    def reset(self) -> dict[str, Any]:
        with self._lock:
            data = validate_config(copy.deepcopy(DEFAULTS))
            ensure_private_dir(self.path.parent)
            self._write(data)
            self._data = data
            return copy.deepcopy(data)
