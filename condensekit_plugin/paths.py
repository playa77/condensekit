"""Locations for app-level settings, logs, runtime state and research trees."""

from __future__ import annotations

import os
from pathlib import Path


def _xdg(env: str, fallback: str) -> Path:
    value = os.environ.get(env)
    return Path(value).expanduser() if value else Path.home() / fallback


def config_path() -> Path:
    override = os.environ.get("CONDENSEKIT_CONFIG_PATH")
    if override:
        return Path(override).expanduser()
    return _xdg("XDG_CONFIG_HOME", ".config") / "condensekit" / "config.json"


def log_path() -> Path:
    override = os.environ.get("CONDENSEKIT_LOG_PATH")
    if override:
        return Path(override).expanduser()
    return _xdg("XDG_STATE_HOME", ".local/state") / "condensekit" / "app.log"


def data_dir() -> Path:
    override = os.environ.get("CONDENSEKIT_DATA_DIR")
    if override:
        return Path(override).expanduser()
    return _xdg("XDG_DATA_HOME", ".local/share") / "condensekit"


def cache_dir() -> Path:
    override = os.environ.get("CONDENSEKIT_CACHE_DIR")
    if override:
        return Path(override).expanduser()
    return _xdg("XDG_CACHE_HOME", ".cache") / "condensekit"


def research_dir() -> Path:
    override = os.environ.get("CONDENSEKIT_RESEARCH_DIR")
    if override:
        return Path(override).expanduser()
    return Path.home() / "RESEARCH"


def ensure_private_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        os.chmod(path, 0o700)
    except OSError:  # pragma: no cover - unusual mounts
        pass
