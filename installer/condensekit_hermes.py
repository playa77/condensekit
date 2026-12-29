#!/usr/bin/env python3
"""Self-contained CondenseKit Hermes plugin installer.

The workbench itself runs inside Hermes Desktop. This executable carries the
complete plugin payload and provides deterministic, offline extraction and
installation without needing Python or Node on the target machine.
"""

from __future__ import annotations

import argparse
import os
import shutil
import sys
import tempfile
import tomllib
import zipfile
from pathlib import Path, PurePosixPath

APP_NAME = "condensekit-hermes"
PREFIX = "condensekit/"
PLUGIN_NAME = "condensekit"


class InstallerError(Exception):
    pass


def payload_candidates() -> list[Path]:
    candidates: list[Path] = []
    bundle = getattr(sys, "_MEIPASS", None)
    if bundle:
        candidates.append(Path(bundle) / "payload.zip")
    here = Path(__file__).resolve()
    candidates.extend(
        [
            here.parent / "payload.zip",
            here.parent.parent / "build" / "payload" / "payload.zip",
        ]
    )
    return candidates


def find_payload() -> Path:
    for candidate in payload_candidates():
        if candidate.is_file():
            return candidate
    raise InstallerError(
        "The embedded plugin payload is missing. Download the release executable again."
    )


def _display_version(raw: str) -> str:
    """Present PEP 440 release candidates with the repository's SemVer spelling."""
    import re

    match = re.fullmatch(r"(\d+\.\d+\.\d+)rc(\d+)", raw)
    return f"{match.group(1)}-rc.{match.group(2)}" if match else raw


def _payload_version(archive: zipfile.ZipFile) -> str:
    try:
        data = archive.read(PREFIX + "pyproject.toml").decode("utf-8")
        return _display_version(str(tomllib.loads(data)["project"]["version"]))
    except (KeyError, ValueError, UnicodeError) as exc:
        raise InstallerError("The embedded plugin payload is corrupt (no valid version).") from exc


def _verify_archive(archive: zipfile.ZipFile) -> int:
    names = archive.namelist()
    if not names:
        raise InstallerError("The embedded plugin payload is empty.")
    seen_root = False
    for name in names:
        path = PurePosixPath(name)
        if path.is_absolute() or ".." in path.parts or "\\" in name:
            raise InstallerError(f"Unsafe path in plugin payload: {name}")
        if path.parts and path.parts[0] == PLUGIN_NAME:
            seen_root = True
    if not seen_root:
        raise InstallerError("The embedded plugin payload has an unexpected layout.")
    required = {PREFIX + "plugin.yaml", PREFIX + "desktop/plugin.js", PREFIX + "dashboard/plugin_api.py"}
    missing = required.difference(names)
    if missing:
        raise InstallerError("The embedded plugin payload is incomplete: " + ", ".join(sorted(missing)))
    return len([name for name in names if not name.endswith("/")])


def _extract_archive(archive: zipfile.ZipFile, destination: Path) -> int:
    destination = destination.expanduser().resolve()
    if destination.exists() and any(destination.iterdir()):
        raise InstallerError(f"Destination is not empty: {destination}")
    destination.mkdir(parents=True, exist_ok=True)
    files = 0
    for info in archive.infolist():
        if info.is_dir():
            continue
        relative = PurePosixPath(info.filename)
        if not relative.parts or relative.parts[0] != PLUGIN_NAME:
            raise InstallerError(f"Unexpected payload entry: {info.filename}")
        parts = relative.parts[1:]
        if not parts or ".." in parts:
            raise InstallerError(f"Unsafe payload entry: {info.filename}")
        target = destination.joinpath(*parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        temporary = target.with_name(target.name + ".partial")
        with archive.open(info) as source, open(temporary, "wb") as sink:
            shutil.copyfileobj(source, sink)
        os.replace(temporary, target)
        files += 1
    return files


def _is_condensekit_install(directory: Path) -> bool:
    manifest = directory / "plugin.yaml"
    if not manifest.is_file():
        return False
    try:
        text = manifest.read_text(encoding="utf-8")
    except OSError:
        return False
    return f"name: {PLUGIN_NAME}" in text.splitlines()


def install(home: Path, *, force: bool) -> tuple[Path, str, int]:
    home = home.expanduser().resolve()
    target = home / "plugins" / PLUGIN_NAME
    if target.exists():
        if not target.is_dir() or not _is_condensekit_install(target):
            raise InstallerError(
                f"Refusing to replace {target}: it is not a CondenseKit plugin installation. Remove it manually if intended."
            )
        if not force:
            raise InstallerError(
                f"CondenseKit is already installed at {target}. Use --force to replace that installation."
            )
    else:
        target.parent.mkdir(parents=True, exist_ok=True)
    staging_root = Path(tempfile.mkdtemp(prefix=".condensekit-install-", dir=str(target.parent)))
    staging = staging_root / PLUGIN_NAME
    try:
        with zipfile.ZipFile(find_payload()) as archive:
            version = _payload_version(archive)
            files = _extract_archive(archive, staging)
        if target.exists():
            backup = staging_root / "previous"
            os.replace(target, backup)
            try:
                os.replace(staging, target)
            except OSError:
                os.replace(backup, target)
                raise
        else:
            os.replace(staging, target)
        return target, version, files
    finally:
        shutil.rmtree(staging_root, ignore_errors=True)


def unpack(destination: Path) -> tuple[Path, str, int]:
    with zipfile.ZipFile(find_payload()) as archive:
        version = _payload_version(archive)
        files = _extract_archive(archive, destination)
    return destination.expanduser().resolve(), version, files


def info() -> tuple[str, int]:
    with zipfile.ZipFile(find_payload()) as archive:
        return _payload_version(archive), _verify_archive(archive)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog=APP_NAME,
        description=(
            "Offline installer for the CondenseKit plugin for Hermes Desktop. "
            "The workbench runs inside Hermes; this executable installs its payload."
        ),
    )
    parser.add_argument("-V", "--version", action="store_true", help="print the embedded CondenseKit version")
    sub = parser.add_subparsers(dest="command", metavar="COMMAND")

    install_parser = sub.add_parser("install", help="install the plugin into a Hermes home")
    install_parser.add_argument(
        "--hermes-home",
        default=os.environ.get("HERMES_HOME") or str(Path.home() / ".hermes"),
        help="Hermes home directory (default: HERMES_HOME or ~/.hermes)",
    )
    install_parser.add_argument(
        "--force",
        action="store_true",
        help="replace an existing CondenseKit installation (never another plugin)",
    )

    unpack_parser = sub.add_parser("extract", help="extract the plugin tree without installing it")
    unpack_parser.add_argument("destination", type=Path)

    sub.add_parser("info", help="show embedded version and payload file count")
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.version:
            version, _ = info()
            print(f"{APP_NAME} {version} (CondenseKit plugin payload)")
            return 0
        if args.command == "info":
            version, count = info()
            print(f"CondenseKit {version}")
            print(f"Payload: {count} files")
            print("Components: backend API, Hermes manifests, built desktop plugin")
            return 0
        if args.command == "install":
            target, version, count = install(Path(args.hermes_home), force=args.force)
            print(f"Installed CondenseKit {version} ({count} files) to {target}")
            print("Next steps:")
            print("  1. Let Hermes install the plugin's declared Python dependencies and enable the agent half.")
            print("  2. Restart/reload the Hermes backend, open Capabilities → Plugins, rescan, and enable Condense.")
            print("  3. Run ⌘K → Condense: open workbench (or the registered shortcut).")
            print("Not changed automatically: Hermes configuration, plugin enable switches, provider keys.")
            return 0
        if args.command == "extract":
            destination, version, count = unpack(args.destination)
            print(f"Extracted CondenseKit {version} ({count} files) to {destination}")
            return 0
        parser.print_help()
        return 0
    except (InstallerError, zipfile.BadZipFile, OSError) as exc:
        print(f"{APP_NAME}: error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
