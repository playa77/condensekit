from __future__ import annotations

import os
import threading
from pathlib import Path

import httpx
import pytest
from youtube_transcript_api import NoTranscriptFound

from condensekit_plugin import acquisition
from condensekit_plugin.errors import (
    Cancelled,
    OutputExists,
    TranscriptError,
    WebFetchError,
)


def minimal_pdf(text: str = "Hello PDF") -> bytes:
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        (
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
            b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
        ),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length "
        + str(len(stream)).encode("ascii")
        + b" >>\nstream\n"
        + stream
        + b"\nendstream",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode("ascii") + obj + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode("ascii")
    out += b"0000000000 65535 f \n"
    for offset in offsets[1:]:
        out += f"{offset:010d} 00000 n \n".encode("ascii")
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode("ascii")
    return bytes(out)


_REAL_HTTPX_CLIENT = httpx.Client


def install_transport(monkeypatch: pytest.MonkeyPatch, handler):
    captured: list[dict] = []

    def factory(*args, **kwargs):
        captured.append({"args": args, "kwargs": dict(kwargs)})
        kwargs["transport"] = httpx.MockTransport(handler)
        return _REAL_HTTPX_CLIENT(*args, **kwargs)

    monkeypatch.setattr(acquisition.httpx, "Client", factory)
    return captured


def test_fetch_web_html_extracts_title_and_visible_text(monkeypatch: pytest.MonkeyPatch) -> None:
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            200,
            headers={"content-type": "text/html; charset=utf-8"},
            text="""<html><head><title>Example Page</title><style>.x{}</style></head>
<body><script>evil()</script><h1>Heading</h1><p>Hello <b>world</b>.</p></body></html>""",
        )

    captured = install_transport(monkeypatch, handler)
    page = acquisition.fetch_web("https://example.com/path")

    assert page.title == "Example Page"
    assert "Heading" in page.text
    assert "Hello world." in page.text
    assert "evil()" not in page.text
    assert "text/html" in requests[0].headers["accept"]
    assert "application/pdf" in requests[0].headers["accept"]
    assert requests[0].headers["user-agent"].startswith("Mozilla/5.0")
    assert captured[0]["kwargs"]["follow_redirects"] is True
    assert captured[0]["kwargs"]["timeout"] == 30.0


def test_fetch_web_plain_text_pdf_and_fallback_title(monkeypatch: pytest.MonkeyPatch) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/plain":
            return httpx.Response(
                200,
                headers={"content-type": "text/plain"},
                content=b"Plain text body",
            )
        if request.url.path == "/file.pdf":
            return httpx.Response(
                200,
                headers={"content-type": "application/pdf"},
                content=minimal_pdf("PDF text body"),
            )
        return httpx.Response(
            200,
            headers={"content-type": "text/html"},
            text="<html><body><p>No title here</p></body></html>",
        )

    install_transport(monkeypatch, handler)
    plain = acquisition.fetch_web("https://example.com/plain")
    assert plain.title == "example.com"
    assert plain.text == "Plain text body"

    pdf = acquisition.fetch_web("https://example.com/file.pdf")
    assert "PDF text body" in pdf.text

    no_title = acquisition.fetch_web("https://docs.example.com/")
    assert no_title.title == "docs.example.com"
    assert "No title here" in no_title.text


def test_fetch_web_errors_and_polite_retries(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(WebFetchError):
        acquisition.fetch_web("example.com")
    with pytest.raises(WebFetchError):
        acquisition.fetch_web("ftp://example.com/file")

    waits: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_cancelable_wait",
        lambda seconds, cancel=None: waits.append(float(seconds)),
    )
    monkeypatch.setattr(
        acquisition,
        "_domain_request_slot",
        lambda domain, **kwargs: __import__("contextlib").nullcontext(),
    )
    calls = {"count": 0}

    def throttled_then_ok(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        if calls["count"] < 3:
            return httpx.Response(429, headers={"content-type": "text/plain"}, text="slow down")
        return httpx.Response(
            200,
            headers={"content-type": "text/html"},
            text="<html><body><p>Eventually ok</p></body></html>",
        )

    install_transport(monkeypatch, throttled_then_ok)
    page = acquisition.fetch_web("https://example.com/retry")
    assert "Eventually ok" in page.text
    assert waits == [10.0, 30.0]
    assert calls["count"] == 3

    calls["count"] = 0
    waits.clear()
    install_transport(
        monkeypatch,
        lambda request: httpx.Response(503, headers={"content-type": "text/plain"}, text="down"),
    )
    with pytest.raises(WebFetchError, match="server error") as exc_info:
        acquisition.fetch_web("https://example.com/down")
    assert exc_info.value.status == 503
    assert waits == [10.0, 30.0]
    assert calls["count"] == 0

    install_transport(
        monkeypatch,
        lambda request: httpx.Response(403, headers={"content-type": "text/plain"}, text="denied"),
    )
    with pytest.raises(WebFetchError, match="blocked") as denied:
        acquisition.fetch_web("https://example.com/denied")
    assert denied.value.status == 403

    install_transport(
        monkeypatch,
        lambda request: httpx.Response(
            200, headers={"content-type": "application/json"}, text='{"not": "a page"}'
        ),
    )
    with pytest.raises(WebFetchError, match="Unsupported content type"):
        acquisition.fetch_web("https://example.com/api")

    install_transport(
        monkeypatch,
        lambda request: httpx.Response(
            200, headers={"content-type": "text/html"}, text="<html><body> </body></html>"
        ),
    )
    with pytest.raises(WebFetchError, match="no readable text"):
        acquisition.fetch_web("https://example.com/empty")

    def unreachable(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("name resolution failed", request=request)

    install_transport(monkeypatch, unreachable)
    with pytest.raises(WebFetchError, match="Could not reach"):
        acquisition.fetch_web("https://unreachable.invalid/")


def test_fetch_web_exa_success_fallback_retry_and_cap(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[httpx.Request] = []
    mode = {"exa": "ok"}

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "api.exa.ai":
            assert request.method == "POST"
            assert request.headers["x-api-key"] == "secret-exa-key"
            body = request.read()
            assert b"https://example.com/article" in body
            if mode["exa"] == "ok":
                return httpx.Response(
                    200,
                    json={
                        "results": [
                            {"title": "Exa Title", "text": "x" * 200_050},
                        ]
                    },
                )
            if mode["exa"] == "retry":
                if sum(1 for r in seen if r.url.host == "api.exa.ai") == 1:
                    return httpx.Response(429, json={"error": "rate limited"})
                return httpx.Response(
                    200, json={"results": [{"title": "Exa Retry", "text": "retry body"}]}
                )
            if mode["exa"] == "error":
                return httpx.Response(500, json={"error": "backend"})
            raise httpx.ConnectError("exa unreachable", request=request)
        return httpx.Response(
            200,
            headers={"content-type": "text/html"},
            text="<html><head><title>Direct Title</title></head><body><p>Direct body</p></body></html>",
        )

    install_transport(monkeypatch, handler)
    waits: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_cancelable_wait",
        lambda seconds, cancel=None: waits.append(float(seconds)),
    )
    monkeypatch.setattr(
        acquisition,
        "_domain_request_slot",
        lambda domain, **kwargs: __import__("contextlib").nullcontext(),
    )

    page = acquisition.fetch_web("https://example.com/article", exa_api_key="secret-exa-key")
    assert page.title == "Exa Title"
    assert len(page.text) == 200_000
    assert all(request.url.host == "api.exa.ai" for request in seen)

    seen.clear()
    mode["exa"] = "retry"
    page = acquisition.fetch_web("https://example.com/article", exa_api_key="secret-exa-key")
    assert page.title == "Exa Retry"
    assert len(seen) == 2
    assert waits == [1.0]

    for failure_mode in ("error", "network"):
        seen.clear()
        waits.clear()
        mode["exa"] = failure_mode
        page = acquisition.fetch_web("https://example.com/article", exa_api_key="secret-exa-key")
        assert page.title == "Direct Title"
        assert "Direct body" in page.text
        assert sum(1 for r in seen if r.url.host == "api.exa.ai") == 1
        assert sum(1 for r in seen if r.url.host == "example.com") == 1


def test_fetch_web_and_wait_cancellation(monkeypatch: pytest.MonkeyPatch) -> None:
    cancel = threading.Event()
    cancel.set()
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        calls["count"] += 1
        return httpx.Response(200, headers={"content-type": "text/plain"}, text="ok")

    install_transport(monkeypatch, handler)
    with pytest.raises(Cancelled):
        acquisition.fetch_web("https://example.com/", cancel=cancel)
    assert calls["count"] == 0

    sleeps: list[float] = []
    event = threading.Event()

    def fake_sleep(seconds: float) -> None:
        sleeps.append(seconds)
        event.set()

    monkeypatch.setattr(acquisition.time, "sleep", fake_sleep)
    with pytest.raises(Cancelled):
        acquisition._cancelable_wait(10.0, event)
    assert sleeps and all(seconds <= 0.25 for seconds in sleeps)


def test_capture_text_writes_and_reuses(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path, text, reused = acquisition.capture_text(
        tmp_path, "example.com", "A: Title?", "first body"
    )
    assert path == tmp_path / "A Title.txt"
    assert path.read_text(encoding="utf-8") == "first body"
    assert text == "first body"
    assert reused is False

    second_path, second_text, second_reused = acquisition.capture_text(
        tmp_path, "example.com", "A: Title?", "different body"
    )
    assert second_path == path
    assert second_text == "first body"
    assert second_reused is True
    assert path.read_text(encoding="utf-8") == "first body"

    fallback_path, fallback_text, fallback_reused = acquisition.capture_text(
        tmp_path, "fallback host", "???", "fallback body"
    )
    assert fallback_path == tmp_path / "fallback host.txt"
    assert fallback_text == "fallback body"
    assert fallback_reused is False

    empty_existing = tmp_path / "empty.txt"
    empty_existing.write_text("", encoding="utf-8")
    replaced_path, replaced_text, replaced_reused = acquisition.capture_text(
        tmp_path, "example.com", "empty", "fresh body"
    )
    assert replaced_path == empty_existing
    assert replaced_text == "fresh body"
    assert replaced_reused is False
    assert empty_existing.read_text(encoding="utf-8") == "fresh body"

    cancel = threading.Event()
    cancel.set()
    with pytest.raises(Cancelled):
        acquisition.capture_text(tmp_path, "x", "cancelled", "body", cancel=cancel)


def test_capture_text_handles_race_with_existing_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_write_new = acquisition.write_new
    calls = {"count": 0}

    def racy_write_new(path: Path, content: str, *, replace: bool = False) -> Path:
        calls["count"] += 1
        if calls["count"] == 1:
            real_write_new(path, "racing body")
            raise OutputExists(str(path))
        return real_write_new(path, content, replace=replace)

    monkeypatch.setattr(acquisition, "write_new", racy_write_new)
    path, text, reused = acquisition.capture_text(tmp_path, "example.com", "Race", "new body")
    assert path.read_text(encoding="utf-8") == "racing body"
    assert text == "racing body"
    assert reused is True


@pytest.mark.parametrize(
    ("ref", "expected"),
    [
        ("dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s", "dQw4w9WgXcQ"),
        ("https://youtu.be/dQw4w9WgXcQ?si=abc", "dQw4w9WgXcQ"),
        ("youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"),
        ("https://www.youtube.com/live/dQw4w9WgXcQ?feature=share", "dQw4w9WgXcQ"),
        ("https://music.youtube.com/watch?v=dQw4w9WgXcQ", "dQw4w9WgXcQ"),
    ],
)
def test_parse_video_id_forms(ref: str, expected: str) -> None:
    assert acquisition.parse_video_id(ref) == expected


@pytest.mark.parametrize(
    "ref",
    [
        "",
        "too-short",
        "https://example.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/watch",
        "https://www.youtube.com/watch?v=bad",
        "ftp://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ],
)
def test_parse_video_id_rejects_invalid(ref: str) -> None:
    with pytest.raises(TranscriptError):
        acquisition.parse_video_id(ref)


def test_fetch_youtube_reuses_capture_and_skips_captions(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(acquisition, "_fetch_oembed_title", lambda video_id, **_: "Saved: Video?")
    captions_called = {"called": False}

    def fail_captions(video_id, **kwargs):
        captions_called["called"] = True
        raise AssertionError("captions must not be fetched when a capture exists")

    monkeypatch.setattr(acquisition, "_fetch_transcript", fail_captions)
    capture = tmp_path / "Saved Video.txt"
    capture.write_text("existing transcript", encoding="utf-8")

    result = acquisition.fetch_youtube("dQw4w9WgXcQ", tmp_path)
    assert result.video_id == "dQw4w9WgXcQ"
    assert result.title == "Saved: Video?"
    assert result.text == "existing transcript"
    assert result.reused is True
    assert result.capture_path == capture
    assert captions_called["called"] is False
    assert capture.read_text(encoding="utf-8") == "existing transcript"


def test_fetch_youtube_saves_new_capture_with_metadata(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(acquisition, "_fetch_oembed_title", lambda video_id, **_: "Fresh Video")
    monkeypatch.setattr(
        acquisition,
        "_fetch_transcript",
        lambda video_id, **_: ("cleaned transcript", "en", True),
    )
    result = acquisition.fetch_youtube("https://youtu.be/dQw4w9WgXcQ", tmp_path)
    assert result.video_id == "dQw4w9WgXcQ"
    assert result.title == "Fresh Video"
    assert result.text == "cleaned transcript"
    assert result.language_code == "en"
    assert result.generated is True
    assert result.reused is False
    assert result.capture_path == tmp_path / "Fresh Video.txt"
    assert result.capture_path.read_text(encoding="utf-8") == "cleaned transcript"


def test_clean_transcript_removes_rollover_and_makes_paragraphs() -> None:
    segments = [
        ("Hello everyone", 0.0, 2.0),
        ("Hello everyone welcome to the show", 1.5, 2.0),
        ("welcome to the show today", 3.0, 2.0),
        ("today we talk about things", 4.0, 2.0),
        ("today we talk about things", 5.0, 2.0),
        ("Things continue", 12.0, 2.0),
    ]
    cleaned = acquisition._clean_transcript(segments)
    assert "00:" not in cleaned
    assert cleaned.lower().count("hello everyone") == 1
    assert cleaned.lower().count("welcome to the show") == 1
    assert cleaned.lower().count("today we talk about things") == 1
    assert "Hello everyone welcome to the show today we talk about things" in cleaned
    assert "Things continue" in cleaned
    assert "\n\n" in cleaned


def test_transcript_uses_standard_fetch_with_browser_session(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)
    instances: list[object] = []

    class FakeList:
        def __iter__(self):
            return iter([])

    class FakeApi:
        def __init__(self, http_client=None) -> None:
            self.http_client = http_client
            self.fetch_languages: list[object] = []
            self.list_calls = 0
            instances.append(self)

        def fetch(self, video_id: str, languages=None):
            self.fetch_languages.append(languages)
            return {
                "snippets": [{"text": "Standard line", "start": 0, "duration": 2}],
                "language_code": "en",
                "is_generated": False,
            }

        def list(self, video_id: str):
            self.list_calls += 1
            return FakeList()

    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", FakeApi)
    text, code, generated_flag = acquisition._fetch_transcript("dQw4w9WgXcQ")
    api = instances[0]
    assert text == "Standard line"
    assert code == "en"
    assert generated_flag is False
    assert api.fetch_languages == [["en"]]
    assert api.list_calls == 0
    assert api.http_client is not None
    headers = api.http_client.headers
    assert headers["User-Agent"].startswith("Mozilla/5.0")
    assert "text/html" in headers["Accept"]
    assert headers["Accept-Language"] == "en-US,en;q=0.9"


def test_transcript_falls_back_to_manual_track_after_no_transcript_found(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)

    class FakeTrack:
        def __init__(self, code: str, generated: bool, line: str) -> None:
            self.language_code = code
            self.is_generated = generated
            self.line = line
            self.fetched = False

        def fetch(self):
            self.fetched = True
            return {
                "snippets": [{"text": self.line, "start": 0, "duration": 2}],
                "language_code": self.language_code,
                "is_generated": self.is_generated,
            }

    class FakeList:
        def __init__(self, tracks: list[FakeTrack]) -> None:
            self.tracks = tracks

        def __iter__(self):
            return iter(self.tracks)

    generated = FakeTrack("de", True, "Erzeugt")
    manual = FakeTrack("de", False, "Hallo")
    listing = FakeList([generated, manual])
    instances: list[object] = []

    class FakeApi:
        def __init__(self, http_client=None) -> None:
            self.fetch_languages: list[object] = []
            self.list_calls = 0
            instances.append(self)

        def fetch(self, video_id: str, languages=None):
            self.fetch_languages.append(languages)
            raise NoTranscriptFound(video_id, languages or [], listing)

        def list(self, video_id: str):
            self.list_calls += 1
            return listing

    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", FakeApi)
    text, code, generated_flag = acquisition._fetch_transcript("dQw4w9WgXcQ")
    api = instances[0]
    assert text == "Hallo"
    assert code == "de"
    assert generated_flag is False
    assert manual.fetched and not generated.fetched
    assert api.fetch_languages == [["en"]]
    assert api.list_calls == 1


def test_transcript_fallback_uses_generated_track_or_reports_no_captions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)

    class FakeTrack:
        language_code = "de"
        is_generated = True

        def fetch(self):
            return {
                "snippets": [{"text": "Erzeugt", "start": 0, "duration": 2}],
                "language_code": "de",
                "is_generated": True,
            }

    class FakeList:
        def __init__(self, tracks: list[FakeTrack]) -> None:
            self.tracks = tracks

        def __iter__(self):
            return iter(self.tracks)

    available_tracks: list[FakeTrack] = [FakeTrack()]

    class FakeApi:
        def __init__(self, http_client=None) -> None:
            self.tracks = available_tracks
            self.fetch_calls = 0
            self.list_calls = 0

        def fetch(self, video_id: str, languages=None):
            self.fetch_calls += 1
            raise NoTranscriptFound(video_id, languages or [], FakeList(self.tracks))

        def list(self, video_id: str):
            self.list_calls += 1
            return FakeList(self.tracks)

    apis: list[FakeApi] = []

    def make_api(http_client=None) -> FakeApi:
        api = FakeApi(http_client=http_client)
        apis.append(api)
        return api

    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", make_api)
    text, code, generated_flag = acquisition._fetch_transcript("dQw4w9WgXcQ")
    assert text == "Erzeugt"
    assert code == "de"
    assert generated_flag is True
    assert apis[-1].fetch_calls == 1
    assert apis[-1].list_calls == 1

    available_tracks.clear()
    with pytest.raises(TranscriptError, match="No captions are available"):
        acquisition._fetch_transcript("dQw4w9WgXcQ")


def test_transcript_rejects_empty_standard_fetch(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)

    class FakeApi:
        def __init__(self, http_client=None) -> None:
            pass

        def fetch(self, video_id: str, languages=None):
            return {
                "snippets": [],
                "language_code": "en",
                "is_generated": False,
            }

        def list(self, video_id: str):
            raise AssertionError("list must not be called for an empty standard fetch")

    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", FakeApi)
    with pytest.raises(TranscriptError, match="empty transcript"):
        acquisition._fetch_transcript("dQw4w9WgXcQ")


def test_fetch_youtube_saves_non_english_transcript_metadata(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(acquisition, "_fetch_oembed_title", lambda video_id, **_: "Deutsches Video")
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)

    class GermanTrack:
        language_code = "de"
        is_generated = False

        def fetch(self):
            return {
                "snippets": [{"text": "Hallo Welt", "start": 0, "duration": 2}],
                "language_code": "de",
                "is_generated": False,
            }

    class FakeList:
        def __iter__(self):
            return iter([GermanTrack()])

    class FakeApi:
        def __init__(self, http_client=None) -> None:
            self.calls: list[str] = []

        def fetch(self, video_id: str, languages=None):
            self.calls.append("fetch")
            raise NoTranscriptFound(video_id, languages or [], FakeList())

        def list(self, video_id: str):
            self.calls.append("list")
            return FakeList()

    apis: list[FakeApi] = []

    def make_api(http_client=None) -> FakeApi:
        api = FakeApi(http_client=http_client)
        apis.append(api)
        return api

    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", make_api)
    result = acquisition.fetch_youtube("dQw4w9WgXcQ", tmp_path)
    assert result.text == "Hallo Welt"
    assert result.language_code == "de"
    assert result.generated is False
    assert result.capture_path.read_text(encoding="utf-8") == "Hallo Welt"
    assert apis[-1].calls == ["fetch", "list"]


def test_transcript_error_mapping() -> None:
    cases = {
        "TranscriptsDisabled": "Captions are disabled",
        "NoTranscriptFound": "No captions are available",
        "VideoUnavailable": "unavailable",
        "AgeRestricted": "age-restricted",
        "RequestBlocked": "bot check",
        "IpBlocked": "IP throttle",
        "PoTokenRequired": "proof-of-origin",
    }
    for class_name, expected in cases.items():
        exc_type = type(class_name, (Exception,), {})
        mapped = acquisition._map_transcript_exception(exc_type("video-id"))
        assert expected.lower() in str(mapped).lower(), class_name


def test_caption_throttle_retries_then_maps(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)
    waits: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_cancelable_wait",
        lambda seconds, cancel=None: waits.append(float(seconds)),
    )
    throttle_cls = type("IpBlocked", (Exception,), {})

    class RetryApi:
        def __init__(self, http_client=None) -> None:
            self.fetch_calls = 0

        def fetch(self, video_id: str, languages=None):
            self.fetch_calls += 1
            raise throttle_cls("video-id")

    api = RetryApi()
    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", lambda **kwargs: api)
    with pytest.raises(TranscriptError, match="rate-limiting"):
        acquisition._fetch_transcript("dQw4w9WgXcQ")
    assert waits == [10.0, 30.0]
    assert api.fetch_calls == 3


def test_twitter_title_retry_and_failure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(acquisition, "_mark_youtube_request", lambda gap, cancel=None: None)
    waits: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_cancelable_wait",
        lambda seconds, cancel=None: waits.append(float(seconds)),
    )
    calls = {"count": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "www.youtube.com"
        assert request.url.path == "/oembed"
        assert "dQw4w9WgXcQ" in str(request.url)
        calls["count"] += 1
        if calls["count"] < 3:
            return httpx.Response(429, text="throttled")
        return httpx.Response(200, json={"title": "A &amp; B"})

    install_transport(monkeypatch, handler)
    assert acquisition._fetch_oembed_title("dQw4w9WgXcQ") == "A & B"
    assert waits == [10.0, 30.0]
    assert calls["count"] == 3

    waits.clear()
    install_transport(monkeypatch, lambda request: httpx.Response(429, text="throttled"))
    with pytest.raises(TranscriptError, match="throttling"):
        acquisition._fetch_oembed_title("dQw4w9WgXcQ")
    assert waits == [10.0, 30.0]

    install_transport(monkeypatch, lambda request: httpx.Response(404, text="no"))
    with pytest.raises(TranscriptError, match="unavailable"):
        acquisition._fetch_oembed_title("dQw4w9WgXcQ")


def test_shared_politeness_stamp_uses_cache_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path))
    now = [1000.0]
    waits: list[float] = []

    monkeypatch.setattr(acquisition.time, "time", lambda: now[0])

    def fake_wait(seconds: float, cancel=None) -> None:
        waits.append(float(seconds))
        now[0] += float(seconds)

    monkeypatch.setattr(acquisition, "_cancelable_wait", fake_wait)

    stamp = tmp_path / "yttget" / "last-request"
    acquisition._mark_youtube_request(2.0, None)
    assert waits == []
    assert stamp.exists()
    assert abs(float(stamp.read_text(encoding="utf-8").strip()) - 1000.0) < 0.01

    acquisition._mark_youtube_request(2.0, None)
    assert waits == [2.0]
    assert abs(float(stamp.read_text(encoding="utf-8").strip()) - 1002.0) < 0.01

    acquisition._mark_youtube_request(1.0, None)
    assert waits == [2.0, 1.0]

    now[0] = 1020.0
    acquisition._mark_youtube_request(2.0, None)
    assert waits == [2.0, 1.0]
    assert abs(float(stamp.read_text(encoding="utf-8").strip()) - 1020.0) < 0.01

    cancel = threading.Event()
    cancel.set()
    with pytest.raises(Cancelled):
        acquisition._mark_youtube_request(2.0, cancel)
    assert abs(float(stamp.read_text(encoding="utf-8").strip()) - 1020.0) < 0.01


def test_shared_politeness_stamp_honors_touch_mtime(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path))
    stamp = tmp_path / "yttget" / "last-request"
    stamp.parent.mkdir(parents=True)
    stamp.write_text("", encoding="utf-8")
    os.utime(stamp, (1000.0, 1000.0))

    monkeypatch.setattr(acquisition.time, "time", lambda: 1000.5)
    waits: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_cancelable_wait",
        lambda seconds, cancel=None: waits.append(float(seconds)),
    )
    acquisition._mark_youtube_request(2.0, None)
    assert len(waits) == 1
    assert abs(waits[0] - 1.5) < 0.01


def test_youtube_requests_share_a_20_second_global_gap_even_on_retries(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert acquisition.YOUTUBE_REQUEST_GAP == 20.0
    gaps: list[float] = []
    monkeypatch.setattr(
        acquisition,
        "_mark_youtube_request",
        lambda gap, cancel=None: gaps.append(float(gap)),
    )
    monkeypatch.setattr(acquisition, "_cancelable_wait", lambda seconds, cancel=None: None)

    install_transport(
        monkeypatch,
        lambda request: httpx.Response(200, json={"title": "Video Title"}),
    )
    assert acquisition._fetch_oembed_title("dQw4w9WgXcQ") == "Video Title"
    assert gaps == [20.0]

    class ThrottledThenOkApi:
        def __init__(self, http_client=None) -> None:
            self.calls = 0

        def fetch(self, video_id: str, languages=None):
            self.calls += 1
            if self.calls < 3:
                raise type("IpBlocked", (Exception,), {})(video_id)
            return {
                "snippets": [{"text": "Caption line", "start": 0, "duration": 2}],
                "language_code": "en",
                "is_generated": False,
            }

    api = ThrottledThenOkApi()
    monkeypatch.setattr(acquisition, "YouTubeTranscriptApi", lambda **kwargs: api)
    gaps.clear()
    text, _code, _generated = acquisition._fetch_transcript("dQw4w9WgXcQ")
    assert text == "Caption line"
    assert gaps == [20.0, 20.0, 20.0]


def test_web_domain_pacing_is_shared_across_threads_and_processes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path))
    now = [1000.0]
    waits: list[float] = []
    monkeypatch.setattr(acquisition.time, "time", lambda: now[0])

    def fake_wait(seconds: float, cancel=None) -> None:
        waits.append(float(seconds))
        now[0] += float(seconds)

    monkeypatch.setattr(acquisition, "_cancelable_wait", fake_wait)
    install_transport(
        monkeypatch,
        lambda request: httpx.Response(
            200, headers={"content-type": "text/plain"}, text="ok"
        ),
    )
    assert acquisition.fetch_web("https://www.Example.com/a").text == "ok"
    assert waits == []
    assert acquisition.fetch_web("https://example.com/b").text == "ok"
    assert len(waits) == 1
    assert abs(waits[0] - acquisition.WEB_DOMAIN_GAP) < 0.01
    before = list(waits)
    assert acquisition.fetch_web("https://other.example.net/c").text == "ok"
    assert waits == before


def test_web_domain_slot_serializes_same_domain_but_allows_other_domains(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("CONDENSEKIT_CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(acquisition, "_wait_for_stamp_slot", lambda *args, **kwargs: None)
    entered_a = threading.Event()
    release_a = threading.Event()
    entered_b = threading.Event()
    entered_c = threading.Event()
    release_c = threading.Event()

    def holder(domain: str, entered: threading.Event, release: threading.Event) -> None:
        with acquisition._domain_request_slot(domain):
            entered.set()
            release.wait(3)

    thread_a = threading.Thread(
        target=holder, args=("https://www.Example.com/a", entered_a, release_a)
    )
    thread_b = threading.Thread(
        target=holder, args=("example.com", entered_b, release_a)
    )
    thread_c = threading.Thread(
        target=holder, args=("other.example.net", entered_c, release_c)
    )
    try:
        thread_a.start()
        assert entered_a.wait(2)
        thread_b.start()
        thread_c.start()
        assert entered_c.wait(2)
        assert not entered_b.wait(0.2)
        release_a.set()
        assert entered_b.wait(2)
    finally:
        release_a.set()
        release_c.set()
        for thread in (thread_a, thread_b, thread_c):
            thread.join(timeout=3)
    assert not any(thread.is_alive() for thread in (thread_a, thread_b, thread_c))
