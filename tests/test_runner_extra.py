import time
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient

from condensekit_plugin import runner as runner_module
from condensekit_plugin.acquisition import TranscriptResult, WebPage
from condensekit_plugin.api import router
from condensekit_plugin.engine import SummaryResult, TransformResult


def client():
    app = FastAPI()
    app.include_router(router, prefix="/api/plugins/condensekit")
    return TestClient(app)


def key(c):
    assert c.put("/api/plugins/condensekit/settings", json={"providers": {"openrouter": {"api_key": "k"}}}).status_code == 200


def wait(c, run_id, timeout=5):
    end = time.time() + timeout
    while time.time() < end:
        run = c.get(f"/api/plugins/condensekit/runs/{run_id}").json()
        if run["status"] != "running":
            return run
        time.sleep(0.01)
    raise AssertionError("timeout")


def fake_summary(text, kind, targets, provider, **kwargs):
    return [SummaryResult(t, "sum", 10, 2, 1, 1, 1, True) for t in targets]


def test_folder_recipe_expands_at_run_time_and_paste_summary_is_daily(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    key(c)
    folder = tmp_path / "incoming"
    folder.mkdir()
    out = tmp_path / "out"
    out.mkdir()
    entry = {"operation": "summarize", "sources": [{"kind": "folder", "path": str(folder)}], "targets": ["10x"]}
    assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry}).status_code == 200
    # The folder was empty when queued; this file must still be picked up at run time.
    (folder / "new.txt").write_text("new document")
    run = wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed" and run["counts"]["ok"] == 1
    assert (folder / "new.10x.md").read_text() == "sum"
    assert not (folder / "data.json.10x.md").exists()
    # Working-document summary is a daily Markdown in the destination, never overwritten.
    doc = c.post("/api/plugins/condensekit/workdocs", json={"text": "pasted words", "title": "Paste"}).json()
    c.post("/api/plugins/condensekit/batch/clear")
    entry = {"operation": "summarize", "sources": [{"kind": "workdoc", "doc_id": doc["id"]}], "targets": ["5x"], "destination": str(out)}
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait(c, started.json()["run"]["id"])
    assert run["status"] == "completed"
    first = Path(run["items"][0]["outputs"][0])
    assert first.parent == out and first.suffix == ".md" and first.read_text() == "sum"
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait(c, started.json()["run"]["id"])
    second = Path(run["items"][0]["outputs"][0])
    assert second != first and second.exists() and first.exists()


def test_file_translation_creates_new_deliverable_and_skips_existing(tmp_path, monkeypatch):
    monkeypatch.setattr(
        runner_module, "translate",
        lambda text, target, provider, context_window_tokens, cancel: TransformResult(
            "Hallo\n", "en→de", 2, 2, 1
        ),
    )
    c = client()
    key(c)
    source = tmp_path / "note.md"
    source.write_text("Hello\n")
    entry = {"operation": "translate", "sources": [{"kind": "file", "path": str(source)}], "language": "auto"}
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    run = wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed" and run["items"][0]["status"] == "ok"
    assert (tmp_path / "note.de.md").read_text() == "Hallo\n"
    assert source.read_text() == "Hello\n"
    (tmp_path / "note.de.md").write_text("keep me")
    c.post("/api/plugins/condensekit/batch/clear")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    run = wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["items"][0]["status"] == "skipped"
    assert (tmp_path / "note.de.md").read_text() == "keep me"


def test_web_entry_reuses_capture_and_youtube_outputs_from_capture(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)

    def web(url, **kwargs):
        return WebPage(title="A Page", text="fresh web text")

    monkeypatch.setattr(runner_module, "fetch_web", web)
    c = client()
    key(c)
    out = tmp_path / "out"
    out.mkdir()
    existing = out / "A Page.txt"
    existing.write_text("older captured text")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {
        "operation": "summarize", "sources": [{"kind": "url", "url": "https://example.test/x"}],
        "targets": ["10x"], "destination": str(out),
    }})
    run = wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed"
    assert existing.read_text() == "older captured text"  # reuse, never overwrite
    assert (out / "A Page.10x.md").exists()

    def yt(ref, folder, cancel=None):
        path = folder / "Video.txt"
        path.write_text("transcript")
        return TranscriptResult("dQw4w9WgXcQ", "Video", "transcript", "en", False, False, path)

    monkeypatch.setattr(runner_module, "fetch_youtube", yt)
    c.post("/api/plugins/condensekit/batch/clear")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {
        "operation": "summarize", "sources": [{"kind": "youtube", "ref": "dQw4w9WgXcQ"}],
        "targets": ["5x"], "destination": str(out),
    }})
    run = wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed"
    assert (out / "Video.5x.md").exists()


def test_analyze_only_has_no_key_requirement_and_fails_without_report(tmp_path, monkeypatch):
    c = client()
    # Never allow tests to call a real installed agent or model.
    assert c.put("/api/plugins/condensekit/settings", json={"hermes_command": str(tmp_path / "no-hermes")}).status_code == 200
    source = tmp_path / "a.txt"
    source.write_text("material")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {
        "operation": "analyze", "sources": [{"kind": "file", "path": str(source)}],
    }})
    # No API key, but no model operation requested: only Hermes delegation is needed.
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait(c, started.json()["run"]["id"], timeout=15)
    assert run["status"] == "completed"
    assert run["items"][0]["status"] == "error"
    assert "missing or not executable" in run["items"][0]["message"]
    assert "API key" not in run["items"][0]["message"]
