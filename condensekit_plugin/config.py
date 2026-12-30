"""Validated, migrated and private on-disk configuration."""

from __future__ import annotations

import copy
import json
import os
import threading
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .errors import ConfigError, ValidationError
from .paths import config_path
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
    "parallel_llm": False,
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
    if not isinstance(merged.get("parallel_llm"), bool):
        raise ValidationError("parallel_llm must be a boolean")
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


PROVIDER_SECRET_ENVS = {
    "openrouter": "CONDENSEKIT_OPENROUTER_API_KEY",
    "opencode_go": "CONDENSEKIT_OPENCODE_GO_API_KEY",
}
EXA_SECRET_ENV = "CONDENSEKIT_EXA_API_KEY"
SECRET_ENV_NAMES = (*PROVIDER_SECRET_ENVS.values(), EXA_SECRET_ENV)


def _without_secrets(data: dict[str, Any]) -> dict[str, Any]:
    out = copy.deepcopy(data)
    out.pop("exa_api_key", None)
    out.pop("api_key", None)
    providers = out.get("providers")
    if isinstance(providers, dict):
        for profile in providers.values():
            if isinstance(profile, dict):
                profile.pop("api_key", None)
    return out


def _scrub_legacy_file(path: Path, raw: Any) -> None:
    """Remove key material from a legacy config file that could not be unlinked."""
    scrubbed = copy.deepcopy(raw) if isinstance(raw, dict) else {}
    scrubbed.pop("exa_api_key", None)
    scrubbed.pop("api_key", None)
    providers = scrubbed.get("providers")
    if isinstance(providers, dict):
        for profile in providers.values():
            if isinstance(profile, dict):
                profile.pop("api_key", None)
    path.write_text(json.dumps(scrubbed, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


class ConfigStore:
    """Hermes-managed configuration: non-secrets in plugin settings, keys in profile secrets."""

    def __init__(self, settings: Any, secrets: Any, legacy_path: Path | None = None) -> None:
        self.settings = settings
        self.secrets = secrets
        self.legacy_path = Path(legacy_path) if legacy_path is not None else config_path()
        self._lock = threading.RLock()

    def _read_settings(self) -> Any:
        try:
            raw = self.settings.get("config")
        except Exception as exc:
            raise ConfigError(f"Cannot read plugin configuration: {exc}") from exc
        if raw is None:
            return None
        if not isinstance(raw, dict):
            raise ConfigError("Configuration is not a JSON object")
        return copy.deepcopy(raw)

    def _write_settings(self, data: dict[str, Any]) -> None:
        try:
            self.settings.set("config", _without_secrets(data))
        except Exception as exc:
            raise ConfigError(f"Cannot save plugin configuration: {exc}") from exc

    def _read_secret(self, env_name: str) -> str | None:
        try:
            value = self.secrets.get(env_name)
        except Exception as exc:
            raise ConfigError(f"Cannot read stored secret {env_name}: {exc}") from exc
        return value if isinstance(value, str) and value else None

    def _write_secret(self, env_name: str, value: str) -> None:
        try:
            self.secrets.set(env_name, value)
        except Exception as exc:
            raise ConfigError(f"Cannot store secret {env_name}: {exc}") from exc
        SECRETS.add(value)

    def _delete_secret(self, env_name: str) -> None:
        try:
            self.secrets.delete(env_name)
        except Exception as exc:
            raise ConfigError(f"Cannot clear secret {env_name}: {exc}") from exc

    def _register_secrets(self, data: dict[str, Any]) -> None:
        SECRETS.add(data.get("exa_api_key"))
        for profile in data.get("providers", {}).values():
            SECRETS.add(profile.get("api_key"))

    def _merge_secrets(self, raw: dict[str, Any]) -> dict[str, Any]:
        data = copy.deepcopy(raw)
        providers = data.get("providers")
        if not isinstance(providers, dict):
            providers = {}
        for provider_id, env_name in PROVIDER_SECRET_ENVS.items():
            value = self._read_secret(env_name)
            if value is None:
                continue
            slot = providers.get(provider_id)
            if slot is None:
                slot = {}
            elif not isinstance(slot, dict):
                continue
            else:
                slot = copy.deepcopy(slot)
            slot["api_key"] = value
            providers[provider_id] = slot
        if providers:
            data["providers"] = providers
        exa = self._read_secret(EXA_SECRET_ENV)
        if exa is not None:
            data["exa_api_key"] = exa
        return data

    def _retire_legacy_file(self, raw: Any) -> None:
        path = self.legacy_path
        try:
            path.unlink()
        except FileNotFoundError:
            return
        except OSError:
            try:
                _scrub_legacy_file(path, raw)
            except OSError as exc:
                raise ConfigError(f"Cannot remove secrets from legacy configuration at {path}: {exc}") from exc

    def _migrate_legacy(self) -> dict[str, Any] | None:
        path = self.legacy_path
        if not path.is_file():
            return None
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ConfigError(f"Cannot read configuration at {path}: {exc}") from exc
        data = migrate_config(raw)
        # Write secrets before settings so a failed secret write leaves both
        # plugin settings unset and the legacy file intact for a clean retry.
        for provider_id, env_name in PROVIDER_SECRET_ENVS.items():
            value = data["providers"][provider_id].get("api_key", "")
            if value:
                self._write_secret(env_name, value)
        if data.get("exa_api_key"):
            self._write_secret(EXA_SECRET_ENV, data["exa_api_key"])
        self._write_settings(data)
        self._retire_legacy_file(raw)
        self._register_secrets(data)
        return data

    def load(self) -> dict[str, Any]:
        with self._lock:
            raw = self._read_settings()
            if raw is None:
                migrated = self._migrate_legacy()
                if migrated is not None:
                    return copy.deepcopy(migrated)
                data = validate_config(copy.deepcopy(DEFAULTS))
                self._write_settings(data)
                self._register_secrets(data)
                return copy.deepcopy(data)
            if self.legacy_path.is_file():
                leftover: Any = {}
                try:
                    leftover = json.loads(self.legacy_path.read_text(encoding="utf-8"))
                except (OSError, ValueError):
                    leftover = {}
                self._retire_legacy_file(leftover)
            data = migrate_config(self._merge_secrets(raw))
            self._register_secrets(data)
            return copy.deepcopy(data)

    def save(self, data: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            try:
                validated = validate_config(data)
            except ValidationError as exc:
                raise ConfigError(str(exc)) from exc
            self._write_settings(validated)
            for provider_id, env_name in PROVIDER_SECRET_ENVS.items():
                value = validated["providers"][provider_id].get("api_key", "")
                if value:
                    self._write_secret(env_name, value)
                else:
                    self._delete_secret(env_name)
            exa = validated.get("exa_api_key", "")
            if exa:
                self._write_secret(EXA_SECRET_ENV, exa)
            else:
                self._delete_secret(EXA_SECRET_ENV)
            self._register_secrets(validated)
            return copy.deepcopy(validated)

    def update(self, changes: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            data = self.load()
            providers = data.get("providers", {})
            incoming = changes.get("providers", {})
            if not isinstance(incoming, dict):
                raise ConfigError("providers must be an object")
            secret_updates: dict[str, str | None] = {}
            for pid, patch in incoming.items():
                if pid not in providers or not isinstance(patch, dict):
                    raise ConfigError(f"Unknown or invalid provider entry: {pid}")
                for key in ("label", "base_url", "api_key", "model_id"):
                    if key in patch:
                        providers[pid][key] = patch[key]
                if "api_key" in patch:
                    value = patch["api_key"]
                    if isinstance(value, str):
                        secret_updates[PROVIDER_SECRET_ENVS[pid]] = value or None
            exa_update: str | None | object = _UNSET
            for key, value in changes.items():
                if key in {"providers", "schema_version"}:
                    continue
                if key in DEFAULTS:
                    data[key] = value
                    if key == "exa_api_key":
                        if isinstance(value, str):
                            exa_update = value or None
            try:
                validated = validate_config(data)
            except ValidationError as exc:
                raise ConfigError(str(exc)) from exc
            self._write_settings(validated)
            for env_name, value in secret_updates.items():
                if value is None:
                    self._delete_secret(env_name)
                else:
                    self._write_secret(env_name, value)
            if exa_update is not _UNSET:
                if exa_update is None:
                    self._delete_secret(EXA_SECRET_ENV)
                else:
                    assert isinstance(exa_update, str)
                    self._write_secret(EXA_SECRET_ENV, exa_update)
            self._register_secrets(validated)
            result = copy.deepcopy(validated)
            # Merge the just-written secret changes so callers see the new state immediately.
            if "providers" in result and isinstance(result["providers"], dict):
                for pid, env_name in PROVIDER_SECRET_ENVS.items():
                    if env_name in secret_updates:
                        result["providers"][pid]["api_key"] = secret_updates[env_name] or ""
            if exa_update is not _UNSET and isinstance(exa_update, str):
                result["exa_api_key"] = exa_update
            elif exa_update is None:
                result["exa_api_key"] = ""
            return result

    def reset(self) -> dict[str, Any]:
        with self._lock:
            data = validate_config(copy.deepcopy(DEFAULTS))
            self._write_settings(data)
            for env_name in SECRET_ENV_NAMES:
                self._delete_secret(env_name)
            return copy.deepcopy(data)


_UNSET = object()
