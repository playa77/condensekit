"""Visible-word counting: Markdown rendered text, never syntax or hidden text."""

from __future__ import annotations

import re

from bs4 import BeautifulSoup
from markdown_it import MarkdownIt

_MD = MarkdownIt("commonmark", {"html": True, "linkify": False, "typographer": False}).enable("table")
_WORD = re.compile(r"[^\W_]+(?:['’\-][^\W_]+)*", re.UNICODE)
_BLANK = re.compile(r"\s+")


def count_plain(text: str) -> int:
    return len(_WORD.findall(text))


def visible_text_from_markdown(text: str) -> str:
    html = _MD.render(text)
    soup = BeautifulSoup(html, "lxml")
    for hidden in soup(["script", "style"]):
        hidden.decompose()
    return soup.get_text(" ")


def count_visible(text: str) -> int:
    return count_plain(visible_text_from_markdown(text))


def count_source(text: str, source_kind: str) -> int:
    if source_kind in {"markdown", "md"}:
        return count_visible(text)
    return count_plain(text)


def normalize_space(text: str) -> str:
    return _BLANK.sub(" ", text).strip()
