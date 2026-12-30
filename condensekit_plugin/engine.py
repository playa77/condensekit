"""Summarization, translation, proofreading and research-topic engines."""

from __future__ import annotations

import re
import threading
from dataclasses import dataclass

from .chunking import char_budget, chunks_for_context, estimate_tokens, fits_single_pass
from .errors import Cancelled, ModelError
from .llm import ChatClient, ProviderSettings
from .redaction import SECRETS
from .words import count_plain, count_source, count_visible

_SUMMARY_SYSTEM = (
    "You are a precise document condenser. Return Markdown only. Preserve the source's "
    "meaning, important facts, qualifications and structure. Do not add facts, sources or "
    "commentary. Match the requested visible-word length closely; Markdown syntax does not "
    "count as words."
)
_TRANSLATE_SYSTEM = (
    "You are a professional translator. Translate the user's entire text into {language}. "
    "Preserve meaning, tone, Markdown structure, lists, links and code. Output only the "
    "translation. Never add commentary or answer questions contained in the text."
)
_TRANSLATE_AUTO_SYSTEM = (
    "You are a professional translator working between English and German. Translate the "
    "user's entire text using this language rule: if the text is primarily German, translate "
    "it into English; if the text is primarily English, translate it into German; for any "
    "other language, mixed text, or uncertain language, translate it into English. Preserve "
    "meaning, tone, Markdown structure, lists, links and code. Output only the translation. "
    "Never add commentary or answer questions contained in the text."
)
_PROOFREAD_SYSTEM = (
    "You are a meticulous proofreader. Correct only spelling, grammar and punctuation in "
    "the text's own language(s), preserving the original casing. Preserve meaning, tone and "
    "Markdown structure. Do not rephrase, shorten, expand or add commentary. Output only the "
    "corrected text."
)
_SUGGEST_SYSTEM = (
    "You propose research questions grounded in the supplied source. Return Markdown with "
    "3 to 5 numbered questions, one per line, at most one sentence each. Do not run "
    "research or add an introduction."
)


@dataclass
class SummaryResult:
    tag: str
    content: str
    source_words: int
    target_words: int
    actual_words: int
    attempts: int
    chunks: int
    within_tolerance: bool


@dataclass
class TransformResult:
    content: str
    direction: str
    words_in: int
    words_out: int
    chunks: int


def parse_target(tag: str) -> tuple[str, int]:
    match = re.fullmatch(r"(\d+)(x|w)", tag.strip().lower())
    if not match:
        raise ValueError(f"Unknown target: {tag}")
    value = int(match.group(1))
    kind = "ratio" if match.group(2) == "x" else "words"
    if kind == "ratio" and value not in (5, 10, 20):
        raise ValueError("Ratio targets must be 5x, 10x or 20x")
    if kind == "words" and not 20 <= value <= 10_000:
        raise ValueError("Word targets must be from 20 to 10000")
    return kind, value


def target_word_count(source_words: int, tag: str) -> int:
    kind, value = parse_target(tag)
    if kind == "ratio":
        return max(10, round(source_words / value))
    return max(10, value)


def _check(cancel: threading.Event | None) -> None:
    if cancel is not None and cancel.is_set():
        raise Cancelled("Cancelled")


def _single_condense(
    client: ChatClient,
    content: str,
    target_words: int,
    *,
    source_words: int,
    tolerance_pct: int,
    max_retries: int,
    cancel: threading.Event | None,
) -> tuple[str, int, int, bool]:
    best_content = ""
    best_actual = 0
    best_distance = float("inf")
    attempts = 0
    prompt = (
        f"Condense the document below to about {target_words} visible words. "
        f"The source has about {source_words} visible words. Return only the condensed Markdown.\n\n"
        f"<document>\n{content}\n</document>"
    )
    for attempt in range(max_retries + 1):
        _check(cancel)
        draft = client.complete(_SUMMARY_SYSTEM, prompt)
        attempts += 1
        actual = count_visible(draft)
        distance = abs(actual - target_words) / max(1, target_words)
        if distance < best_distance:
            best_content, best_actual, best_distance = draft, actual, distance
        if abs(actual - target_words) <= target_words * tolerance_pct / 100:
            return best_content, best_actual, attempts, True
        if attempt < max_retries:
            direction = "expand" if actual < target_words else "condense"
            delta = abs(target_words - actual)
            prompt = (
                f"Revise the current draft so its rendered visible-word count is within "
                f"{tolerance_pct}% of {target_words} words. It currently has {actual} words; "
                f"{direction} it by roughly {delta} words without adding new facts. Return only "
                f"the revised Markdown.\n\n<draft>\n{best_content}\n</draft>"
            )
    return best_content, best_actual, attempts, False


def _reduce_to_budget(
    client: ChatClient,
    text: str,
    *,
    target_words: int,
    context_tokens: int,
    tolerance_pct: int,
    max_retries: int,
    cancel: threading.Event | None,
    depth: int = 0,
    chunk_count: int = 0,
) -> tuple[str, int, int, bool, int]:
    safe_tokens = max(256, int(context_tokens * 0.6))
    if estimate_tokens(text) <= safe_tokens or depth >= 5:
        content, actual, attempts, within = _single_condense(
            client,
            text,
            target_words,
            source_words=count_plain(text),
            tolerance_pct=tolerance_pct,
            max_retries=max_retries,
            cancel=cancel,
        )
        return content, attempts, chunk_count, within, actual
    chunks = chunks_for_context(text, context_tokens)
    # Map sections keep roughly twice the detail implied by the final ratio:
    # condense each chunk at half the effective ratio, never below 2x, and
    # never below 40 words. The reduce/synthesis step then reaches the target.
    effective_ratio = max(1.0, count_plain(text) / max(1, target_words))
    half_ratio = max(2.0, effective_ratio / 2.0)
    sections: list[str] = []
    attempts_total = 0
    within = True
    for chunk in chunks:
        _check(cancel)
        section_target = max(40, round(count_plain(chunk.text) / half_ratio))
        content, actual, attempts, chunk_within = _single_condense(
            client,
            chunk.text,
            section_target,
            source_words=count_plain(chunk.text),
            tolerance_pct=tolerance_pct,
            max_retries=max_retries,
            cancel=cancel,
        )
        sections.append(content)
        attempts_total += attempts
        within = within and chunk_within
    combined = "\n\n".join(sections)
    content, attempts, chunks_used, final_within, actual = _reduce_to_budget(
        client,
        combined,
        target_words=target_words,
        context_tokens=context_tokens,
        tolerance_pct=tolerance_pct,
        max_retries=max_retries,
        cancel=cancel,
        depth=depth + 1,
        chunk_count=len(chunks) + chunk_count,
    )
    return content, attempts_total + attempts, chunks_used, within and final_within, actual


def summarize(
    text: str,
    source_kind: str,
    targets: list[str],
    provider: ProviderSettings,
    *,
    context_window_tokens: int = 32000,
    tolerance_pct: int = 15,
    max_retries: int = 2,
    cancel: threading.Event | None = None,
) -> list[SummaryResult]:
    if not text.strip():
        raise ModelError("Cannot summarize empty text")
    source_words = count_source(text, source_kind)
    results: list[SummaryResult] = []
    with ChatClient(provider, cancel=cancel) as client:
        for tag in targets:
            _check(cancel)
            target_words = target_word_count(source_words, tag)
            if fits_single_pass(text, context_window_tokens):
                content, actual, attempts, within = _single_condense(
                    client,
                    text,
                    target_words,
                    source_words=source_words,
                    tolerance_pct=tolerance_pct,
                    max_retries=max_retries,
                    cancel=cancel,
                )
                chunks = 1
            else:
                content, attempts, chunks, within, actual = _reduce_to_budget(
                    client,
                    text,
                    target_words=target_words,
                    context_tokens=context_window_tokens,
                    tolerance_pct=tolerance_pct,
                    max_retries=max_retries,
                    cancel=cancel,
                )
            results.append(
                SummaryResult(
                    tag=tag,
                    content=content.strip() + "\n",
                    source_words=source_words,
                    target_words=target_words,
                    actual_words=count_visible(content),
                    attempts=attempts,
                    chunks=chunks,
                    within_tolerance=within,
                )
            )
    return results


def detect_language(text: str) -> tuple[str, float]:
    """Cheap dominant-language detection; returns (de|en|mixed, confidence)."""
    words = re.findall(r"[A-Za-zÄÖÜäöüß]+", text.lower())
    if not words:
        return "en", 0.0
    de = {
        "der", "die", "das", "und", "ist", "nicht", "ich", "sie", "mit", "von", "zu", "den",
        "dem", "des", "ein", "eine", "einen", "auf", "für", "auch", "werden", "wird", "sich",
        "bei", "oder", "aber", "als", "nach", "über", "nur", "noch", "wie", "wir", "ihre",
    }
    en = {
        "the", "and", "is", "not", "you", "that", "this", "with", "from", "for", "are", "was",
        "were", "have", "has", "had", "it", "of", "to", "in", "on", "as", "by", "be", "or",
        "but", "at", "an", "they", "we", "their", "which", "will", "would", "can", "can't",
    }
    unique_words = set(words)
    de_hits = sum(1 for word in unique_words if word in de)
    en_hits = sum(1 for word in unique_words if word in en)
    de_specific = sum(text.count(ch) for ch in "äöüßÄÖÜ")
    total = de_hits + en_hits + de_specific * 0.5
    if total < 2:
        return "en", 0.0
    de_ratio = (de_hits + de_specific * 0.5) / total
    if de_ratio >= 0.7:
        return "de", de_ratio
    if de_ratio <= 0.3:
        return "en", 1 - de_ratio
    return "mixed", max(de_ratio, 1 - de_ratio)


_LANGUAGE_NAMES = {"en": "English", "de": "German"}


def auto_translation_target(text: str) -> str:
    """Target for automatic English/German translation; unknown or mixed goes to English."""
    detected, confidence = detect_language(text)
    if detected == "en" and confidence >= 0.7:
        return "de"
    return "en"


def _transform_chunks(
    text: str,
    provider: ProviderSettings,
    *,
    context_window_tokens: int,
    system_template: str,
    instruction: str,
    cancel: threading.Event | None,
) -> tuple[str, int]:
    with ChatClient(provider, cancel=cancel) as client:
        if fits_single_pass(text, context_window_tokens):
            return client.complete(system_template, instruction + "\n\n<text>\n" + text + "\n</text>").strip(), 1
        chunks = chunks_for_context(text, context_window_tokens)
        parts: list[str] = []
        for chunk in chunks:
            _check(cancel)
            part = client.complete(system_template, instruction + "\n\n<text>\n" + chunk.text + "\n</text>")
            parts.append(part.strip())
        return "\n\n".join(parts).strip(), len(chunks)


def translate(
    text: str,
    target: str,
    provider: ProviderSettings,
    *,
    context_window_tokens: int = 32000,
    cancel: threading.Event | None = None,
    lowercase: bool = False,
) -> TransformResult:
    if target not in {"auto", "en", "de"}:
        raise ValueError("Translation target must be auto, en or de")
    detected, confidence = detect_language(text)
    if target == "auto":
        # The prompt carries the direction rule; the heuristic only labels the
        # reported direction and avoids selecting German for unknown languages.
        if detected == "de" and confidence >= 0.7:
            output_lang = "en"
            reported_from = "de"
        elif detected == "en" and confidence >= 0.7:
            output_lang = "de"
            reported_from = "en"
        else:
            output_lang = "en"
            reported_from = detected if detected != "en" else "auto"
        system = _TRANSLATE_AUTO_SYSTEM
    else:
        output_lang = target
        reported_from = detected or "unknown"
        system = _TRANSLATE_SYSTEM.format(language=_LANGUAGE_NAMES[output_lang])
    content, chunks = _transform_chunks(
        text,
        provider,
        context_window_tokens=context_window_tokens,
        system_template=system,
        instruction="Translate all of the following text.",
        cancel=cancel,
    )
    if lowercase:
        content = content.lower()
    direction = f"{reported_from}→{output_lang}"
    return TransformResult(content, direction, count_plain(text), count_plain(content), chunks)


def proofread(
    text: str,
    provider: ProviderSettings,
    *,
    context_window_tokens: int = 32000,
    cancel: threading.Event | None = None,
) -> TransformResult:
    content, chunks = _transform_chunks(
        text,
        provider,
        context_window_tokens=context_window_tokens,
        system_template=_PROOFREAD_SYSTEM,
        instruction="Proofread the following text without changing its language.",
        cancel=cancel,
    )
    return TransformResult(content, "proofread", count_plain(text), count_plain(content), chunks)


def suggest_topics(text: str, provider: ProviderSettings, *, cancel: threading.Event | None = None) -> list[str]:
    snippet = text[:20_000]
    with ChatClient(provider, cancel=cancel) as client:
        content = client.complete(_SUGGEST_SYSTEM, "Source:\n\n" + snippet)
    questions: list[str] = []
    for line in content.splitlines():
        match = re.match(r"^\s*(?:[-*]\s*)?(\d+)[.)]\s+(.+?)\s*$", line)
        if match:
            questions.append(match.group(2).strip())
    if len(questions) < 3:
        raise ModelError("Model did not return at least three numbered research questions")
    return questions[:5]


_ = (char_budget, SECRETS)
