"""Polite web/YouTube acquisition and save-once text captures."""

from __future__ import annotations

import fcntl
import hashlib
import html
import logging
import math
import os
import re
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

import httpx
import youtube_transcript_api as _youtube_transcript_api
from bs4 import BeautifulSoup
from youtube_transcript_api import YouTubeTranscriptApi

from .errors import (
    Cancelled,
    ExtractionError,
    OutputExists,
    TranscriptError,
    WebFetchError,
)
from .extraction import (
    _decode_text,
    _extract_pdf_document,
    _visible_text_from_soup,
)
from .naming import capture_output
from .output import read_existing_text, write_new
from .paths import cache_dir

logger = logging.getLogger("condensekit")

_ORIGINAL_TRANSCRIPT_API = YouTubeTranscriptApi

BROWSER_USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
WEB_ACCEPT = (
    "text/html,application/xhtml+xml,application/xml;q=0.9,"
    "application/pdf;q=0.8,text/plain;q=0.7,*/*;q=0.5"
)
WEB_ACCEPT_LANGUAGE = "en-US,en;q=0.9"

EXA_CONTENTS_URL = "https://api.exa.ai/contents"
EXA_TEXT_LIMIT = 200_000
EXA_TIMEOUT = 10.0
EXA_RETRY_WAIT = 1.0

WEB_RETRY_WAITS = (10.0, 30.0)
WEB_DOMAIN_GAP = 2.0
YOUTUBE_RETRY_WAITS = (10.0, 30.0)
YOUTUBE_TIMEOUT = 30.0
# All YouTube title and caption requests share this global start-to-start gap.
YOUTUBE_REQUEST_GAP = 20.0
_CANCEL_SLICE = 0.25

_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
    "youtu.be",
    "www.youtu.be",
}


@dataclass
class WebPage:
    title: str
    text: str


@dataclass
class TranscriptResult:
    video_id: str
    title: str
    text: str
    language_code: str
    generated: bool
    reused: bool
    capture_path: Path


def _is_cancelled(cancel: object) -> bool:
    return cancel is not None and bool(cancel.is_set())  # type: ignore[attr-defined]


def _check_cancel(cancel: object) -> None:
    if _is_cancelled(cancel):
        raise Cancelled("Cancelled")


def _cancelable_wait(seconds: float, cancel: object = None) -> None:
    """Sleep in short slices so cancellation is observed promptly."""
    remaining = max(0.0, float(seconds))
    while remaining > 0:
        _check_cancel(cancel)
        step = min(_CANCEL_SLICE, remaining)
        time.sleep(step)
        remaining -= step
    _check_cancel(cancel)


def _http_client(
    *,
    timeout: float,
    headers: dict[str, str] | None = None,
    follow_redirects: bool = True,
) -> httpx.Client:
    return httpx.Client(
        timeout=timeout,
        headers=headers,
        follow_redirects=follow_redirects,
    )


def _safe_url(url: str) -> str:
    """Keep host and path in logs; drop userinfo, query strings and fragments."""
    try:
        parsed = urlparse(url)
    except ValueError:
        return "<invalid-url>"
    path = parsed.path or "/"
    if len(path) > 100:
        path = path[:97] + "..."
    return f"{parsed.hostname or ''}{path}"


def _parse_web_url(url: str) -> tuple[str, str]:
    if not isinstance(url, str):
        raise WebFetchError("Enter a full http(s) URL.")
    candidate = url.strip()
    if not candidate or any(ch.isspace() for ch in candidate):
        raise WebFetchError("Enter a full http(s) URL (for example https://example.com).")
    try:
        parsed = urlparse(candidate)
    except ValueError as exc:
        raise WebFetchError(f"Invalid URL: {exc}") from exc
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc or not parsed.hostname:
        raise WebFetchError("Enter a full http(s) URL (including the scheme and host).")
    try:
        _ = parsed.port
    except ValueError as exc:
        raise WebFetchError(f"Invalid URL port: {exc}") from exc
    return candidate, parsed.hostname.lower()


def _parse_retry_after(response: object, default: float, maximum: float = 10.0) -> float:
    headers = getattr(response, "headers", None)
    value: object = None
    if headers is not None:
        try:
            value = headers.get("retry-after")
        except Exception:
            value = None
    if value is None:
        return default
    try:
        seconds = float(str(value).strip())
    except (TypeError, ValueError):
        return default
    if not math.isfinite(seconds):
        return default
    return max(0.0, min(seconds, maximum))


def _extract_web_response(response: object, fallback_host: str, cancel: object) -> WebPage:
    _check_cancel(cancel)
    body = getattr(response, "content", b"")
    if not isinstance(body, (bytes, bytearray)):
        body = bytes(body) if body is not None else b""
    data = bytes(body)

    headers = getattr(response, "headers", {}) or {}
    try:
        raw_content_type = headers.get("content-type", "") or ""
    except Exception:
        raw_content_type = ""
    content_type = str(raw_content_type).split(";", 1)[0].strip().lower()

    if not content_type or content_type == "application/octet-stream":
        head = data.lstrip()[:64].lower()
        if head.startswith(b"%pdf-"):
            content_type = "application/pdf"
        elif head.startswith((b"<!doctype html", b"<html", b"<head", b"<body")):
            content_type = "text/html"
        elif head:
            content_type = "text/plain"

    title = fallback_host
    if content_type in {"text/html", "application/xhtml+xml"}:
        try:
            decoded = _decode_text(data, "Web page")
            soup = BeautifulSoup(decoded, "lxml")
            title_tag = soup.find("title")
            if title_tag is not None:
                candidate = re.sub(r"\s+", " ", title_tag.get_text(" ", strip=True)).strip()
                if candidate:
                    title = html.unescape(candidate)
            text = _visible_text_from_soup(soup)
        except ExtractionError as exc:
            raise WebFetchError(f"Could not decode the web page: {exc}") from exc
        except Exception as exc:
            raise WebFetchError(f"Could not parse the web page HTML: {exc}") from exc
    elif content_type == "text/plain":
        try:
            text = _decode_text(data, "Web page").strip()
        except ExtractionError as exc:
            raise WebFetchError(f"Could not decode the web page text: {exc}") from exc
    elif content_type == "application/pdf":
        try:
            text, pdf_title = _extract_pdf_document(data)
        except ExtractionError as exc:
            raise WebFetchError(str(exc)) from exc
        if pdf_title:
            title = pdf_title
    else:
        shown = content_type or "unknown"
        raise WebFetchError(
            f"Unsupported content type '{shown}'. Only HTML, XHTML, plain text and PDF pages are supported."
        )

    if not text or not text.strip():
        raise WebFetchError("The page contained no readable text.")
    title = re.sub(r"\s+", " ", title).strip() or fallback_host
    return WebPage(title=title, text=text.strip())


def _exa_fetch(
    url: str,
    fallback_host: str,
    api_key: str,
    cancel: object,
) -> WebPage | None:
    headers = {
        "x-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "condensekit/1.0",
    }
    exa_domain = _normalize_domain(urlparse(EXA_CONTENTS_URL).hostname or "api.exa.ai")
    try:
        with _http_client(timeout=EXA_TIMEOUT, headers=headers, follow_redirects=True) as client:
            for attempt in range(2):
                _check_cancel(cancel)
                try:
                    with _domain_request_slot(exa_domain, cancel=cancel):
                        response = client.post(
                            EXA_CONTENTS_URL,
                            json={"urls": [url], "text": True},
                        )
                except (
                    httpx.TimeoutException,
                    httpx.HTTPError,
                    httpx.InvalidURL,
                    OSError,
                ):
                    return None
                status = int(getattr(response, "status_code", 0))
                if status == 429 and attempt == 0:
                    wait = _parse_retry_after(response, EXA_RETRY_WAIT)
                    logger.warning(
                        "Exa rate-limited contents request (HTTP 429); waiting %.1fs before one retry",
                        wait,
                    )
                    _cancelable_wait(wait, cancel)
                    continue
                if not (200 <= status < 300):
                    return None
                try:
                    payload = response.json()
                except Exception:
                    return None
                if not isinstance(payload, dict):
                    return None
                results = payload.get("results")
                item: object = None
                if isinstance(results, list) and results:
                    item = results[0]
                elif isinstance(results, dict):
                    item = results
                elif "text" in payload:
                    item = payload
                if not isinstance(item, dict):
                    return None
                raw_text = item.get("text")
                if not isinstance(raw_text, str) or not raw_text.strip():
                    return None
                title = item.get("title")
                if not isinstance(title, str) or not title.strip():
                    title = fallback_host
                title = re.sub(r"\s+", " ", html.unescape(title)).strip() or fallback_host
                text = raw_text.strip()[:EXA_TEXT_LIMIT]
                if not text:
                    return None
                return WebPage(title=title, text=text)
    except Cancelled:
        raise
    except Exception:
        return None
    return None


def fetch_web(
    url: str,
    *,
    exa_api_key: str = "",
    cancel: object = None,
    timeout: float = 30.0,
) -> WebPage:
    """Fetch a web page politely, optionally asking Exa first and falling back."""
    _check_cancel(cancel)
    clean_url, fallback_host = _parse_web_url(url)

    if exa_api_key and exa_api_key.strip():
        page = _exa_fetch(clean_url, fallback_host, exa_api_key.strip(), cancel)
        if page is not None:
            _check_cancel(cancel)
            logger.info("Web fetch OK source=exa url=%s chars=%d", _safe_url(clean_url), len(page.text))
            return page
        logger.info("Exa unavailable for %s; falling back to direct HTTP", _safe_url(clean_url))

    logger.info("Web fetch START source=http url=%s", _safe_url(clean_url))
    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": WEB_ACCEPT,
        "Accept-Language": WEB_ACCEPT_LANGUAGE,
    }
    domain = _normalize_domain(fallback_host)
    with _http_client(timeout=timeout, headers=headers, follow_redirects=True) as client:
        for attempt in range(3):
            _check_cancel(cancel)
            try:
                with _domain_request_slot(domain, cancel=cancel):
                    response = client.get(clean_url)
            except httpx.TimeoutException as exc:
                raise WebFetchError(
                    f"Timed out fetching {clean_url} after {timeout:g} seconds."
                ) from exc
            except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError) as exc:
                raise WebFetchError(f"Could not reach {clean_url}: {exc}") from exc

            status = int(getattr(response, "status_code", 0))
            retryable = status == 429 or 500 <= status <= 599
            if retryable:
                if attempt < 2:
                    wait = WEB_RETRY_WAITS[attempt]
                    logger.warning(
                        "Web fetch for %s returned HTTP %s; waiting %.0fs before retry %d/2",
                        _safe_url(clean_url),
                        status,
                        wait,
                        attempt + 1,
                    )
                    _cancelable_wait(wait, cancel)
                    continue
                if status == 429:
                    raise WebFetchError(
                        "The site is throttling requests (HTTP 429) after 3 attempts. Try again later.",
                        status=status,
                    )
                raise WebFetchError(
                    f"The site returned a server error (HTTP {status}) after 3 attempts.",
                    status=status,
                )

            if status in {401, 403, 406, 407, 451}:
                raise WebFetchError(
                    f"The site refused the request (HTTP {status}); automated access may be blocked.",
                    status=status,
                )
            if status >= 400:
                raise WebFetchError(
                    f"The page could not be fetched (HTTP {status}).",
                    status=status,
                )
            if not (200 <= status < 300):
                raise WebFetchError(
                    f"Unexpected HTTP response ({status}) while fetching the page.",
                    status=status,
                )
            page = _extract_web_response(response, fallback_host, cancel)
            logger.info("Web fetch OK source=http url=%s chars=%d", _safe_url(clean_url), len(page.text))
            return page

    raise WebFetchError(f"Could not fetch {clean_url}.")


def _absolute_folder(folder: Path) -> Path:
    folder_path = Path(folder)
    if not folder_path.is_absolute():
        folder_path = folder_path.resolve()
    return folder_path


def capture_text(
    folder: Path,
    fallback: str,
    title: str,
    text: str,
    cancel: object = None,
) -> tuple[Path, str, bool]:
    """Save ``<title>.txt`` once; reuse any existing non-empty capture."""
    _check_cancel(cancel)
    folder_path = _absolute_folder(folder)
    path = capture_output(folder_path, title, fallback)
    existing = read_existing_text(path)
    if existing is not None:
        logger.info("Capture reused path=%s chars=%d", path.name, len(existing))
        return path, existing, True
    _check_cancel(cancel)
    try:
        write_new(path, text)
    except OutputExists:
        existing = read_existing_text(path)
        if existing is not None:
            logger.info("Capture reused path=%s chars=%d", path.name, len(existing))
            return path, existing, True
        # A zero-byte/corrupt capture is not usable evidence; replace it
        # atomically while preserving the no-overwrite rule for real captures.
        write_new(path, text, replace=True)
    logger.info("Capture saved path=%s chars=%d", path.name, len(text))
    return path, text, False


def parse_video_id(ref: str) -> str:
    """Parse an 11-character YouTube id or a supported YouTube URL form."""
    if not isinstance(ref, str):
        raise TranscriptError("Enter a YouTube URL or 11-character video ID.")
    raw = ref.strip()
    if not raw:
        raise TranscriptError("Enter a YouTube URL or 11-character video ID.")
    if _YOUTUBE_ID_RE.fullmatch(raw):
        return raw

    candidate = raw
    if "://" not in candidate:
        lowered = candidate.lower()
        if lowered.startswith(
            (
                "youtu.be/",
                "www.youtu.be/",
                "youtube.com/",
                "www.youtube.com/",
                "m.youtube.com/",
                "music.youtube.com/",
                "youtube-nocookie.com/",
                "www.youtube-nocookie.com/",
            )
        ):
            candidate = "https://" + candidate
        else:
            raise TranscriptError(f"Invalid YouTube URL or video ID: {raw}")

    try:
        parsed = urlparse(candidate)
    except ValueError as exc:
        raise TranscriptError("Invalid YouTube URL.") from exc
    if parsed.scheme.lower() not in {"http", "https"}:
        raise TranscriptError("YouTube URL must use http or https.")
    host = (parsed.hostname or "").lower()
    if host not in _YOUTUBE_HOSTS:
        raise TranscriptError(f"Invalid YouTube URL or video ID: {raw}")
    path_parts = [part for part in (parsed.path or "").split("/") if part]
    video_id: str | None = None
    if host in {"youtu.be", "www.youtu.be"}:
        if path_parts:
            video_id = path_parts[0]
    else:
        if not path_parts:
            raise TranscriptError(f"Invalid YouTube URL or video ID: {raw}")
        first = path_parts[0].lower()
        if first == "watch":
            values = parse_qs(parsed.query).get("v") or []
            if values:
                video_id = values[0]
        elif first in {"shorts", "embed", "live", "v"} and len(path_parts) >= 2:
            video_id = path_parts[1]
    if video_id and _YOUTUBE_ID_RE.fullmatch(video_id):
        return video_id
    raise TranscriptError(f"Invalid YouTube URL or video ID: {raw}")


def _stamp_path() -> Path:
    return cache_dir() / "yttget" / "last-request"


def _normalize_domain(host: str) -> str:
    normalized = (host or "").strip().lower()
    if "://" in normalized:
        normalized = urlparse(normalized).hostname or normalized
    normalized = normalized.rstrip(".")
    if normalized.startswith("www."):
        normalized = normalized[4:]
    return normalized or "unknown"


def _domain_stamp_path(host: str) -> Path:
    digest = hashlib.sha256(_normalize_domain(host).encode("utf-8")).hexdigest()[:32]
    return cache_dir() / "web-politeness" / f"{digest}.stamp"


def _read_stamp_timestamp(fd: int, existed: bool, stat_result: os.stat_result) -> float:
    raw = os.pread(fd, 128, 0)
    parsed_stamp: float | None = None
    if raw:
        try:
            parsed_stamp = float(raw.decode("utf-8", "ignore").strip().split()[0])
        except (ValueError, IndexError):
            parsed_stamp = None
        if parsed_stamp is not None and not math.isfinite(parsed_stamp):
            parsed_stamp = None
    if parsed_stamp is not None:
        # Content written by a cooperating tool is authoritative; this
        # also keeps tests with a controlled clock deterministic.
        return parsed_stamp
    if existed or stat_result.st_size > 0:
        # A companion tool may update the stamp via touch/mtime only.
        return float(stat_result.st_mtime)
    return 0.0


def _wait_for_stamp_slot(
    fd: int,
    existed: bool,
    stat_result: os.stat_result,
    min_gap: float,
    cancel: object,
    label: str,
) -> None:
    last = _read_stamp_timestamp(fd, existed, stat_result)
    now = time.time()
    remaining = (last + min_gap) - now if last > 0 else 0.0
    if remaining > 0:
        logger.info("Waiting %.2fs for shared %s politeness gap", remaining, label)
        _cancelable_wait(remaining, cancel)
    _check_cancel(cancel)
    now = time.time()
    payload = f"{now:.6f}\n".encode("ascii")
    os.lseek(fd, 0, os.SEEK_SET)
    os.write(fd, payload)
    os.ftruncate(fd, len(payload))
    os.fsync(fd)


def _mark_youtube_request(min_gap: float, cancel: object) -> None:
    """Reserve the next YouTube request slot using the shared stamp file."""
    _check_cancel(cancel)
    path = _stamp_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise TranscriptError(f"Could not prepare YouTube politeness directory: {exc}") from exc

    existed = path.exists()
    try:
        fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as exc:
        raise TranscriptError(f"Could not open YouTube politeness stamp: {exc}") from exc
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX)
        except OSError as exc:
            raise TranscriptError(f"Could not lock YouTube politeness stamp: {exc}") from exc
        try:
            _wait_for_stamp_slot(
                fd, existed, os.fstat(fd), min_gap, cancel, "YouTube"
            )
        finally:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            except OSError:  # pragma: no cover - unusual filesystems
                pass
    finally:
        os.close(fd)


@contextmanager
def _domain_request_slot(domain: str, *, cancel: object = None) -> Iterator[None]:
    """Serialize and pace connections to one site across threads and processes.

    The exclusive file lock is held for the whole request, so the same domain
    never has overlapping retrieval connections. A shared start timestamp adds
    the minimum gap between consecutive request starts.
    """
    _check_cancel(cancel)
    host = _normalize_domain(domain)
    path = _domain_stamp_path(host)
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise WebFetchError(f"Could not prepare web politeness directory: {exc}") from exc

    existed = path.exists()
    try:
        fd = os.open(path, os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as exc:
        raise WebFetchError(f"Could not open web politeness stamp: {exc}") from exc
    try:
        while True:
            _check_cancel(cancel)
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                _cancelable_wait(_CANCEL_SLICE, cancel)
            except OSError as exc:
                raise WebFetchError(f"Could not lock web politeness stamp: {exc}") from exc
        try:
            _wait_for_stamp_slot(
                fd, existed, os.fstat(fd), WEB_DOMAIN_GAP, cancel, f"{host} web"
            )
            yield
        finally:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            except OSError:  # pragma: no cover - unusual filesystems
                pass
    finally:
        os.close(fd)


def _fetch_oembed_title(video_id: str, *, cancel: object = None) -> str:
    watch_url = f"https://www.youtube.com/watch?v={video_id}"
    oembed_url = "https://www.youtube.com/oembed?" + urlencode({"url": watch_url, "format": "json"})
    headers = {
        "User-Agent": BROWSER_USER_AGENT,
        "Accept": "application/json",
    }
    for attempt in range(3):
        _check_cancel(cancel)
        _mark_youtube_request(YOUTUBE_REQUEST_GAP, cancel)
        try:
            with _http_client(
                timeout=YOUTUBE_TIMEOUT, headers=headers, follow_redirects=True
            ) as client:
                response = client.get(oembed_url)
        except httpx.TimeoutException as exc:
            raise TranscriptError(
                "Timed out contacting YouTube to look up the video title."
            ) from exc
        except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError) as exc:
            raise TranscriptError(
                f"Could not reach YouTube to look up the video title: {exc}"
            ) from exc

        _check_cancel(cancel)
        status = int(getattr(response, "status_code", 0))
        if status == 429 or 500 <= status <= 599:
            if attempt < 2:
                wait = YOUTUBE_RETRY_WAITS[attempt]
                logger.warning(
                    "YouTube title lookup returned HTTP %s; waiting %.0fs before retry %d/2",
                    status,
                    wait,
                    attempt + 1,
                )
                _cancelable_wait(wait, cancel)
                continue
            if status == 429:
                raise TranscriptError(
                    "YouTube is throttling requests (HTTP 429) after retries. Try again later."
                )
            raise TranscriptError(
                f"YouTube returned a server error (HTTP {status}) while looking up the video title."
            )
        if status in {401, 403, 404}:
            raise TranscriptError(
                f"YouTube video {video_id} is unavailable, private, or age-restricted (HTTP {status})."
            )
        if status >= 400:
            raise TranscriptError(f"Could not look up the YouTube video title (HTTP {status}).")
        if not (200 <= status < 300):
            raise TranscriptError(f"Unexpected HTTP response ({status}) from YouTube title lookup.")
        try:
            payload = response.json()
        except Exception as exc:
            raise TranscriptError("YouTube returned an invalid title response.") from exc
        if not isinstance(payload, dict):
            raise TranscriptError("YouTube returned an invalid title response.")
        title = payload.get("title")
        if isinstance(title, str) and title.strip():
            return re.sub(r"\s+", " ", html.unescape(title)).strip()
        return video_id
    raise TranscriptError("Could not look up the YouTube video title.")


def _select_transcript(transcript_list: Any) -> Any:
    """Choose the best available caption track, preferring manual English."""
    manual_english: list[tuple[str, Any]] = []
    manual_other: list[Any] = []
    generated_english: list[tuple[str, Any]] = []
    generated_other: list[Any] = []
    try:
        iterable: Any = iter(transcript_list)
    except TypeError:
        if hasattr(transcript_list, "find_transcript"):
            return transcript_list.find_transcript(["en"])
        return None

    for item in iterable:
        code = getattr(item, "language_code", None)
        if not isinstance(code, str):
            code = getattr(item, "languageCode", None)
        if not isinstance(code, str):
            continue
        lower = code.lower()
        is_english = lower == "en" or lower.startswith("en-") or lower.startswith("en_")
        is_generated = bool(
            getattr(item, "is_generated", False) or getattr(item, "isGenerated", False)
        )
        if is_english:
            (generated_english if is_generated else manual_english).append((code, item))
        else:
            (generated_other if is_generated else manual_other).append(item)

    def choose_english(candidates: list[tuple[str, Any]]) -> Any:
        for code, item in candidates:
            if code.lower() == "en":
                return item
        return candidates[0][1] if candidates else None

    selected = choose_english(manual_english)
    if selected is not None:
        return selected
    if manual_other:
        return manual_other[0]
    selected = choose_english(generated_english)
    if selected is not None:
        return selected
    if generated_other:
        return generated_other[0]
    return None


def _snippet_fields(item: object) -> tuple[str, float, float]:
    if isinstance(item, dict):
        raw_text = item.get("text", "")
        start = item.get("start", 0.0)
        duration = item.get("duration", 0.0)
    else:
        raw_text = getattr(item, "text", "")
        start = getattr(item, "start", 0.0)
        duration = getattr(item, "duration", 0.0)
    text = raw_text if isinstance(raw_text, str) else ""
    try:
        start_value = float(start)
    except (TypeError, ValueError):
        start_value = 0.0
    try:
        duration_value = float(duration)
    except (TypeError, ValueError):
        duration_value = 0.0
    return text, start_value, duration_value


def _fetched_segments(fetched: Any) -> list[tuple[str, float, float]]:
    raw_items: Any = getattr(fetched, "snippets", None)
    if raw_items is None and isinstance(fetched, dict):
        raw_items = fetched.get("snippets")
        if raw_items is None:
            raw_items = fetched.get("transcript")
    if raw_items is None:
        if isinstance(fetched, (str, bytes)):
            return []
        try:
            raw_items = list(fetched)
        except TypeError:
            return []
    if isinstance(raw_items, dict):
        raw_items = [raw_items]
    segments: list[tuple[str, float, float]] = []
    try:
        iterator: Any = iter(raw_items)
    except TypeError:
        return segments
    for item in iterator:
        segments.append(_snippet_fields(item))
    return segments


def _join_caption_tokens(tokens: list[str]) -> str:
    text = " ".join(tokens)
    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    text = re.sub(r"([(\[])\s+", r"\1", text)
    return re.sub(r"\s+", " ", text).strip()


def _normalize_overlap_token(token: str) -> str:
    normalized = re.sub(r"[^\w]+", "", token, flags=re.UNICODE)
    return normalized or token


def _clean_transcript(segments: list[tuple[str, float, float]]) -> str:
    """Remove caption rollover duplicates and normalize into plain paragraphs."""
    clean_segments: list[tuple[list[str], float, float]] = []
    emitted_normalized: list[str] = []

    for raw_text, start, duration in segments:
        tokens = raw_text.split()
        if not tokens:
            continue
        normalized = [_normalize_overlap_token(token) for token in tokens]
        # Rollover captions repeat a suffix of the previous line as a prefix of
        # the next one. Strip the longest matching suffix/prefix overlap.
        max_overlap = min(len(emitted_normalized), len(normalized), 30)
        overlap = 0
        for size in range(max_overlap, 0, -1):
            if emitted_normalized[-size:] == normalized[:size]:
                overlap = size
                break
        tokens = tokens[overlap:]
        normalized = normalized[overlap:]
        if not tokens:
            continue
        # Also drop an exact repeated line that is not a prefix overlap.
        if emitted_normalized and normalized == emitted_normalized[-len(normalized) :]:
            continue
        clean_segments.append((tokens, start, duration))
        emitted_normalized.extend(normalized)

    if not clean_segments:
        return ""

    paragraphs: list[str] = []
    current_tokens: list[str] = []
    previous_end: float | None = None

    def flush() -> None:
        nonlocal current_tokens
        if current_tokens:
            paragraphs.append(_join_caption_tokens(current_tokens))
            current_tokens = []

    for tokens, start, duration in clean_segments:
        if previous_end is not None and start - previous_end > 2.0:
            flush()
        current_tokens.extend(tokens)
        previous_end = start + duration if duration > 0 else start
        joined = " ".join(current_tokens)
        if len(joined) >= 600:
            flush()

    flush()
    return "\n\n".join(paragraph for paragraph in paragraphs if paragraph).strip()


def _short_error_message(exc: Exception) -> str:
    message = " ".join(str(exc).split())
    if len(message) > 300:
        message = message[:300].rstrip() + "..."
    return message or type(exc).__name__


def _is_throttle_exception(exc: Exception) -> bool:
    names = {cls.__name__ for cls in type(exc).__mro__}
    if "IpBlocked" in names:
        return True
    if "RequestBlocked" in names:
        return False
    if "PoTokenRequired" in names or "NoTranscriptFound" in names:
        return False
    lowered_names = {name.lower() for name in names}
    if any(
        marker in name
        for name in lowered_names
        for marker in ("throttl", "ratelimit", "rate_limit", "toomany", "too_many")
    ):
        return True
    if "YouTubeRequestFailed" in names:
        message = _short_error_message(exc)
        return bool(re.search(r"\b429\b", message)) or "too many requests" in message.lower()
    message = _short_error_message(exc).lower()
    return bool(re.search(r"\b429\b", message)) and "too many requests" in message


def _map_transcript_exception(exc: Exception) -> TranscriptError:
    names = {cls.__name__ for cls in type(exc).__mro__}
    message = _short_error_message(exc)
    lower = message.lower()

    if (
        "PoTokenRequired" in names
        or "proof of origin" in lower
        or "proof-of-origin" in lower
        or "po token" in lower
        or "po_token" in lower
    ):
        return TranscriptError(
            "YouTube requires a proof-of-origin (PO) token for this video, so its transcript cannot be retrieved."
        )
    if "AgeRestricted" in names or "age-restricted" in lower or "age restricted" in lower:
        return TranscriptError(
            "This YouTube video is age-restricted; captions cannot be retrieved without authentication."
        )
    if (
        "TranscriptsDisabled" in names
        or "subtitles are disabled" in lower
        or "transcripts are disabled" in lower
    ):
        return TranscriptError("Captions are disabled for this YouTube video.")
    if (
        "NoTranscriptFound" in names
        or "NoTranscriptReturned" in names
        or "no transcripts were found" in lower
    ):
        return TranscriptError("No captions are available for this YouTube video.")
    if "InvalidVideoId" in names:
        return TranscriptError("The YouTube video identifier is invalid.")
    if "VideoUnavailable" in names or "no longer available" in lower:
        return TranscriptError("This YouTube video is unavailable.")
    if "VideoUnplayable" in names:
        reason = getattr(exc, "reason", None)
        detail = f": {reason}" if reason else ""
        return TranscriptError(f"This YouTube video cannot be played{detail}.")
    if "IpBlocked" in names:
        return TranscriptError(
            "YouTube is rate-limiting requests from this IP address (IP throttle). Try again later."
        )
    if (
        "RequestBlocked" in names
        or "bot check" in lower
        or "not a bot" in lower
        or "confirm you're not a bot" in lower
    ):
        return TranscriptError(
            "YouTube blocked the request with a bot check. Try again later or from a different network."
        )
    if "YouTubeDataUnparsable" in names:
        return TranscriptError("YouTube returned unreadable video data; try again later.")
    if "YouTubeRequestFailed" in names:
        if re.search(r"\b429\b", message) or "too many requests" in lower:
            return TranscriptError(
                "YouTube is rate-limiting requests from this IP address (HTTP 429). Try again later."
            )
        return TranscriptError(f"YouTube request failed while retrieving captions: {message}")
    if "too many requests" in lower or "rate limit" in lower:
        return TranscriptError(
            "YouTube is rate-limiting requests from this IP address (IP throttle). Try again later."
        )
    if any(
        name in names
        for name in (
            "RequestException",
            "ConnectError",
            "ReadTimeout",
            "Timeout",
            "ConnectionError",
        )
    ):
        return TranscriptError(f"Could not reach YouTube to fetch the transcript: {message}")
    return TranscriptError(f"Could not retrieve the YouTube transcript: {message}")


def _transcript_api_class() -> Any:
    """Resolve the transcript API class while honoring common mock targets."""
    if YouTubeTranscriptApi is not _ORIGINAL_TRANSCRIPT_API:
        return YouTubeTranscriptApi
    return getattr(_youtube_transcript_api, "YouTubeTranscriptApi", _ORIGINAL_TRANSCRIPT_API)


def _fetch_transcript(
    video_id: str,
    *,
    cancel: object = None,
) -> tuple[str, str, bool]:
    for attempt in range(3):
        _check_cancel(cancel)
        _mark_youtube_request(YOUTUBE_REQUEST_GAP, cancel)
        try:
            api: Any = _transcript_api_class()()
            direct_fetch = not hasattr(api, "list")
            fetched: Any
            selected_code: str = "en"
            selected_generated = False
            if direct_fetch:
                fetched = api.fetch(video_id, languages=["en"])
            else:
                transcript_list = api.list(video_id)
                selected: Any = _select_transcript(transcript_list)
                if selected is None:
                    raise TranscriptError(
                        "No captions are available for this YouTube video."
                    )
                raw_selected_code = getattr(selected, "language_code", None)
                if isinstance(raw_selected_code, str) and raw_selected_code:
                    selected_code = raw_selected_code
                selected_generated = bool(getattr(selected, "is_generated", False))
                fetched = selected.fetch()

            _check_cancel(cancel)
            raw_language = getattr(fetched, "language_code", None)
            if isinstance(raw_language, str) and raw_language:
                language_code = raw_language
            elif isinstance(fetched, dict):
                dict_language = fetched.get("language_code")
                language_code = (
                    dict_language
                    if isinstance(dict_language, str) and dict_language
                    else selected_code
                )
            else:
                language_code = selected_code
            raw_generated = getattr(fetched, "is_generated", None)
            if raw_generated is None and isinstance(fetched, dict):
                raw_generated = fetched.get("is_generated")
            generated = selected_generated if raw_generated is None else bool(raw_generated)

            segments = _fetched_segments(fetched)
            text = _clean_transcript(segments)
            if not text.strip():
                raise TranscriptError("The video returned an empty transcript.")
            return text, language_code, generated
        except Cancelled:
            raise
        except TranscriptError:
            raise
        except Exception as exc:
            if _is_throttle_exception(exc) and attempt < 2:
                wait = YOUTUBE_RETRY_WAITS[attempt]
                logger.warning(
                    "YouTube transcript request was throttled (%s); waiting %.0fs before retry %d/2",
                    type(exc).__name__,
                    wait,
                    attempt + 1,
                )
                _cancelable_wait(wait, cancel)
                continue
            raise _map_transcript_exception(exc) from exc

    raise TranscriptError("Could not retrieve the YouTube transcript.")


def fetch_youtube(
    ref: str,
    folder: Path,
    *,
    cancel: object = None,
) -> TranscriptResult:
    """Fetch a YouTube transcript into a reusable capture."""
    _check_cancel(cancel)
    video_id = parse_video_id(ref)
    logger.info("YouTube transcript START video=%s", video_id)
    title = _fetch_oembed_title(video_id, cancel=cancel)
    folder_path = _absolute_folder(folder)
    capture_path = capture_output(folder_path, title, video_id)

    existing = read_existing_text(capture_path)
    if existing is not None:
        logger.info("Reusing saved YouTube transcript capture for %s", video_id)
        return TranscriptResult(
            video_id=video_id,
            title=title,
            text=existing,
            language_code="en",
            generated=False,
            reused=True,
            capture_path=capture_path,
        )

    text, language_code, generated = _fetch_transcript(video_id, cancel=cancel)
    logger.info(
        "YouTube transcript OK video=%s language=%s generated=%s chars=%d",
        video_id, language_code, generated, len(text),
    )
    saved_path, saved_text, reused = capture_text(folder_path, video_id, title, text, cancel=cancel)
    return TranscriptResult(
        video_id=video_id,
        title=title,
        text=saved_text,
        language_code=language_code,
        generated=generated,
        reused=reused,
        capture_path=saved_path,
    )
