"""Output names, self-exclusion and daily sequence allocation."""

from __future__ import annotations

import os
import re
from datetime import date
from pathlib import Path

SUPPORTED_EXTENSIONS = {
    ".txt",
    ".md",
    ".rst",
    ".html",
    ".htm",
    ".tex",
    ".org",
    ".adoc",
    ".pdf",
    ".docx",
    ".odt",
    ".rtf",
    ".epub",
    ".fb2",
}

_OUTPUT_PATTERNS = [
    re.compile(r"\.(?:5|10|20)x\.md$", re.I),
    re.compile(r"\.\d+w\.md$", re.I),
    re.compile(r"\.analysis\.md$", re.I),
    re.compile(r"\.research\.md$", re.I),
    re.compile(r"\.(?:en|de)\.md$", re.I),
    re.compile(r"\.proofread\.md$", re.I),
    re.compile(r"\.draft\.md$", re.I),
    re.compile(r"^\d{4}-\d{2}-\d{2}-\d{3,}\.(?:md|txt)$", re.I),
]
_DAILY = re.compile(r"^(\d{4}-\d{2}-\d{2})-(\d{3,})\.(md|txt)$")
_BAD_NAME = re.compile(r"[^\w\-. ()]+", re.UNICODE)


def is_generated_output(name: str) -> bool:
    return any(pattern.search(name) for pattern in _OUTPUT_PATTERNS)


def is_source_name(name: str) -> bool:
    return Path(name).suffix.lower() in SUPPORTED_EXTENSIONS and not is_generated_output(name)


def sanitize_title(title: str, fallback: str = "capture", max_len: int = 120) -> str:
    text = _BAD_NAME.sub(" ", title or "")
    text = re.sub(r"\s+", " ", text).strip(" .")
    text = text[:max_len].rstrip(" .")
    if not text or text in {".", ".."}:
        text = _BAD_NAME.sub(" ", fallback or "capture").strip(" .") or "capture"
    return text


def file_output(folder: Path, stem: str, tag: str) -> Path:
    return folder / f"{sanitize_title(stem, 'source')}.{tag}.md"


def analysis_output(folder: Path, stem: str) -> Path:
    return folder / f"{sanitize_title(stem, 'source')}.analysis.md"


def transform_output(folder: Path, stem: str, operation: str, language: str | None = None) -> Path:
    suffix = language if operation == "translate" and language else "proofread"
    return folder / f"{sanitize_title(stem, 'source')}.{suffix}.md"


def capture_output(folder: Path, title: str, fallback: str) -> Path:
    return folder / f"{sanitize_title(title, fallback)}.txt"


def research_output(folder: Path, slug: str) -> Path:
    return folder / f"{slug}.research.md"


def kebab_slug(text: str, fallback: str = "source", max_words: int = 6, max_len: int = 64) -> str:
    words = re.findall(r"[a-z0-9]+", (text or "").lower())
    if not words:
        words = [fallback]
    slug = "-".join(words[:max_words])[:max_len].strip("-")
    return slug or fallback


def allocate_research_slug(base: str, research_root: Path, folder: Path) -> tuple[str, Path, Path]:
    """Pick a non-colliding audit tree and report copy."""
    for n in range(1, 10_000):
        slug = base if n == 1 else f"{base}-{n}"
        tree = research_root / slug
        copy = research_output(folder, slug)
        if not tree.exists() and not copy.exists():
            return slug, tree, copy
    raise OSError("Unable to allocate a unique research slug")


def next_daily_sequence(folder: Path, suffix: str, day: date | None = None) -> tuple[str, Path]:
    stamp = (day or date.today()).isoformat()
    highest = 0
    try:
        names = os.listdir(folder)
    except FileNotFoundError:
        names = []
    for name in names:
        match = _DAILY.match(name)
        if match and match.group(1) == stamp and match.group(3) == suffix:
            highest = max(highest, int(match.group(2)))
    seq = highest + 1
    return f"{stamp}-{seq:03d}.{suffix}", folder / f"{stamp}-{seq:03d}.{suffix}"
