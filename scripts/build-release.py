#!/usr/bin/env python3
"""Build the CondenseKit release tree, plugin archive and offline installer executable."""

from __future__ import annotations

import hashlib
import platform
import re
import shutil
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
RELEASE = DIST / "release"
BUILD = ROOT / "build"


def version() -> str:
    data = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))
    return str(data["project"]["version"])


def semver(raw: str) -> str:
    match = re.fullmatch(r"(\d+\.\d+\.\d+)rc(\d+)", raw)
    return f"{match.group(1)}-rc.{match.group(2)}" if match else raw


def run(argv: list[str]) -> None:
    print("+", " ".join(argv), flush=True)
    subprocess.run(argv, cwd=ROOT, check=True)


def write_plugin_zip(plugin_dir: Path, target: Path) -> None:
    """Archive the clean plugin tree under a top-level ``condensekit/`` folder."""
    files = sorted(p for p in plugin_dir.rglob("*") if p.is_file())
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in files:
            relative = path.relative_to(plugin_dir).as_posix()
            archive.write(path, f"condensekit/{relative}")


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def main() -> int:
    if platform.system() != "Linux" or platform.machine() not in {"x86_64", "AMD64"}:
        print("Release executables are built on Linux x86_64.", file=sys.stderr)
        return 2
    raw_version = version()
    label = semver(raw_version)

    # The committed bundle must correspond to the UI source being released.
    run(["npm", "--prefix", "scripts", "run", "build"])
    run([sys.executable, "scripts/package-plugin.py"])
    plugin_dir = DIST / "condensekit"
    if not (plugin_dir / "desktop" / "plugin.js").is_file():
        raise SystemExit("desktop/plugin.js is missing from the packaged plugin")

    if RELEASE.exists():
        shutil.rmtree(RELEASE)
    RELEASE.mkdir(parents=True)
    payload_dir = BUILD / "payload"
    if payload_dir.exists():
        shutil.rmtree(payload_dir)
    payload_dir.mkdir(parents=True)
    payload = payload_dir / "payload.zip"
    write_plugin_zip(plugin_dir, payload)

    archive = RELEASE / f"condensekit-{raw_version}.zip"
    shutil.copy2(payload, archive)

    executable = RELEASE / f"condensekit-hermes-{raw_version}-linux-x86_64"
    work = BUILD / "pyinstaller"
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    run([
        sys.executable, "-m", "PyInstaller",
        "--noconfirm", "--clean", "--onefile",
        "--name", executable.name,
        "--distpath", str(RELEASE),
        "--workpath", str(work / "work"),
        "--specpath", str(work),
        "--add-data", f"{payload}:.",
        str(ROOT / "installer" / "condensekit_hermes.py"),
    ])

    installer_script = RELEASE / "install.sh"
    shutil.copy2(ROOT / "install.sh", installer_script)
    installer_script.chmod(0o755)

    artifacts = [executable, archive, installer_script]
    sums = RELEASE / "SHA256SUMS"
    lines = [f"{sha256(path)}  {path.name}" for path in sorted(artifacts, key=lambda p: p.name)]
    sums.write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(f"\nCondenseKit {label} artifacts (install.sh is served from the same tag):")
    for path in sorted(RELEASE.iterdir()):
        print(f"  {path.name}  ({path.stat().st_size / (1024 * 1024):.2f} MiB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
