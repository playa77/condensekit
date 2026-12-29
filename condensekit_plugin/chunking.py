"""Conservative token estimation and paragraph/sentence/hard text chunking."""

from __future__ import annotations

import re
from dataclasses import dataclass

CHARS_PER_TOKEN = 3.5


def estimate_tokens(text: str) -> float:
    return len(text) / CHARS_PER_TOKEN


def char_budget(tokens: int) -> int:
    return max(1, int(tokens * CHARS_PER_TOKEN))


@dataclass(frozen=True)
class Chunk:
    text: str
    index: int


def _split_preserving(pattern: str, text: str) -> list[str]:
    return [part for part in re.split(pattern, text) if part]


def _units(text: str) -> list[str]:
    paragraphs = re.split(r"(\n\s*\n)", text)
    return [p for p in paragraphs if p]


def _fit(units: list[str], max_chars: int, joiner: str) -> list[str]:
    chunks: list[str] = []
    current = ""
    for unit in units:
        if len(unit) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            sentences = _split_preserving(r"(?<=[.!?])\s+", unit)
            sub = ""
            for sentence in sentences:
                if len(sentence) > max_chars:
                    if sub:
                        chunks.append(sub)
                        sub = ""
                    for start in range(0, len(sentence), max_chars):
                        chunks.append(sentence[start : start + max_chars])
                elif sub and len(sub) + len(joiner) + len(sentence) > max_chars:
                    chunks.append(sub)
                    sub = sentence
                else:
                    sub = sentence if not sub else sub + joiner + sentence
            if sub:
                chunks.append(sub)
            continue
        if current and len(current) + len(joiner) + len(unit) > max_chars:
            chunks.append(current)
            current = unit
        else:
            current = unit if not current else current + joiner + unit
    if current:
        chunks.append(current)
    return chunks


def split_for_budget(text: str, budget_chars: int) -> list[Chunk]:
    """Paragraph first, then sentence, then hard split, preserving text order."""
    budget_chars = max(64, budget_chars)
    if len(text) <= budget_chars:
        return [Chunk(text, 0)] if text else []
    parts = _fit(_units(text), budget_chars, "")
    # Paragraph units already contain their original separators; hard-split fragments
    # are trimmed only at chunk boundary blank lines.
    return [Chunk(part.strip(), i) for i, part in enumerate(p for p in parts if p.strip())]


def chunks_for_context(text: str, context_tokens: int) -> list[Chunk]:
    safe_tokens = max(256, int(context_tokens * 0.6))
    return split_for_budget(text, char_budget(int(safe_tokens * 0.85)))


def fits_single_pass(text: str, context_tokens: int) -> bool:
    return estimate_tokens(text) <= context_tokens * 0.6
