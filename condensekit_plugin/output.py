"""Atomic exclusive output creation and private revision writes."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

from .errors import OutputExists, OutputWriteError
from .naming import next_daily_sequence


def _fsync_dir(directory: Path) -> None:
    try:
        fd = os.open(directory, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError:  # pragma: no cover - filesystems without dir fsync
        pass


def write_new(path: Path, content: str, *, replace: bool = False) -> Path:
    """Write a new file atomically; refuse to replace unless explicitly asked.

    Temporary files are hidden, 0600 and located in the destination directory so
    rename/link is same-filesystem. The hard-link publication step makes
    "do not overwrite" atomic against another CondenseKit process.
    """
    path = Path(path)
    if not path.is_absolute():
        raise OutputWriteError("Output path must be absolute")
    parent = path.parent
    if not parent.is_dir():
        raise OutputWriteError(f"Output folder does not exist: {parent}")
    if not replace and path.exists():
        raise OutputExists(str(path))
    fd, tmp_name = tempfile.mkstemp(prefix=".condensekit-", suffix=".tmp", dir=str(parent))
    tmp = Path(tmp_name)
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "wb") as handle:
            handle.write(content.encode("utf-8"))
            handle.flush()
            os.fsync(handle.fileno())
        if replace:
            os.replace(tmp, path)
        else:
            try:
                os.link(tmp, path)
            except FileExistsError as exc:
                raise OutputExists(str(path)) from exc
            except OSError:
                # Restrictive filesystems: exclusive direct creation, still no overwrite.
                try:
                    target_fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                except FileExistsError as exc:
                    raise OutputExists(str(path)) from exc
                with os.fdopen(target_fd, "wb") as target:
                    target.write(content.encode("utf-8"))
                    target.flush()
                    os.fsync(target.fileno())
        _fsync_dir(parent)
        return path
    except OutputExists:
        raise
    except OSError as exc:
        raise OutputWriteError(f"Could not write {path.name}: {exc}") from exc
    finally:
        try:
            tmp.unlink()
        except FileNotFoundError:
            pass


def write_private_replace(path: Path, content: str) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    return write_new(path, content, replace=True)


def allocate_daily_write(folder: Path, suffix: str, content: str) -> Path:
    """Allocate the next daily sequence at write time, retrying external races."""
    for _ in range(100):
        _, path = next_daily_sequence(folder, suffix)
        try:
            return write_new(path, content)
        except OutputExists:
            continue
    raise OutputWriteError("Unable to allocate a daily output sequence")


def read_existing_text(path: Path) -> str | None:
    try:
        if path.exists() and path.is_file():
            text = path.read_text(encoding="utf-8")
            return text if text.strip() else None
    except (OSError, UnicodeError):
        return None
    return None
