#!/usr/bin/env python3
"""Assemble the small, installable Hermes plugin tree without dev environments."""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FILES = ("plugin.yaml", "__init__.py", "pyproject.toml", "README.md", "LICENSE", "CHANGELOG.md")
DIRECTORIES = ("dashboard", "condensekit_plugin", "desktop", "docs/adr")


def ignore(_directory: str, names: list[str]) -> set[str]:
    return {
        name
        for name in names
        if name in {"__pycache__", "node_modules", ".pytest_cache", ".mypy_cache", ".ruff_cache"}
        or name.endswith((".pyc", ".pyo", ".map"))
    }


def build(output: Path) -> None:
    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)
    for name in FILES:
        shutil.copy2(ROOT / name, output / name)
    for relative in DIRECTORIES:
        source = ROOT / relative
        shutil.copytree(source, output / relative, ignore=ignore)
    # The desktop half is one installed ESM file. Source, tests and build tools
    # stay in the repository and must not count against the 64 MB Hermes copy cap.
    desktop = output / "desktop"
    for child in list(desktop.iterdir()):
        if child.name != "plugin.js":
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink()
    size = sum(p.stat().st_size for p in output.rglob("*") if p.is_file())
    if size > 64 * 1024 * 1024:
        raise SystemExit(f"Packaged plugin is {size} bytes, above Hermes's 64 MB desktop-half limit")
    print(f"Packaged {output} ({size / 1024:.0f} KiB)")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "dist" / "condensekit")
    args = parser.parse_args()
    output = args.output.expanduser().resolve()
    dist = (ROOT / "dist").resolve()
    if output == dist or dist not in output.parents:
        # This command replaces its output directory; keep that operation inside
        # the repository's dedicated dist tree so a mistyped path cannot delete
        # unrelated files.
        print(f"Refusing to package outside {dist}: {output}", file=sys.stderr)
        return 2
    build(output)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
