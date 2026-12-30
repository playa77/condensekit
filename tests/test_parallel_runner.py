from __future__ import annotations

import threading
import time

from condensekit_plugin import runner as runner_module
from condensekit_plugin.acquisition import WebPage
from condensekit_plugin.engine import SummaryResult
from condensekit_plugin.errors import Cancelled, ModelAuthError
from tests.fakes import make_client


def _client():
    return make_client()


def _add_key(c):
    assert c.put(
        "/api/plugins/condensekit/settings",
        json={"providers": {"openrouter": {"api_key": "k"}}},
    ).status_code == 200


def _wait(c, run_id, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        run = c.get(f"/api/plugins/condensekit/runs/{run_id}").json()
        if run["status"] != "running":
            return run
        time.sleep(0.01)
    raise AssertionError("timeout")


def _fake_summary(text, kind, targets, provider, **kwargs):
    return [SummaryResult(t, "sum\n", 10, 2, 1, 1, 1, True) for t in targets]


def _add_file_entries(c, tmp_path, count: int):
    files = []
    for index in range(count):
        path = tmp_path / f"doc-{index:02d}.txt"
        path.write_text(f"document {index}")
        files.append(path)
        entry = {
            "operation": "summarize",
            "sources": [{"kind": "file", "path": str(path)}],
            "targets": ["10x"],
        }
        assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry}).status_code == 200
    return files


def test_parallel_llm_setting_persists_and_run_body_can_override(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", _fake_summary)
    c = _client()
    _add_key(c)
    saved = c.put("/api/plugins/condensekit/settings", json={"parallel_llm": True})
    assert saved.status_code == 200
    assert saved.json()["parallel_llm"] is True
    _add_file_entries(c, tmp_path, 1)
    run = _wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["parallel_llm"] is True
    c.post("/api/plugins/condensekit/batch/clear")
    _add_file_entries(c, tmp_path, 1)
    run = _wait(
        c,
        c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": False}).json()["run"]["id"],
    )
    assert run["parallel_llm"] is False
    bad = c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": "yes"})
    assert bad.status_code == 422


def test_parallel_llm_default_stays_sequential(tmp_path, monkeypatch):
    active = 0
    peak = 0
    lock = threading.Lock()

    def tracking_summary(text, kind, targets, provider, **kwargs):
        nonlocal active, peak
        with lock:
            active += 1
            peak = max(peak, active)
        time.sleep(0.02)
        with lock:
            active -= 1
        return _fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", tracking_summary)
    c = _client()
    _add_key(c)
    _add_file_entries(c, tmp_path, 4)
    run = _wait(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed"
    assert run["parallel_llm"] is False
    assert peak == 1


def test_parallel_llm_runs_at_most_eight_workers(tmp_path, monkeypatch):
    active = 0
    peak = 0
    lock = threading.Lock()
    eight_running = threading.Event()
    release = threading.Event()

    def gated_summary(text, kind, targets, provider, **kwargs):
        nonlocal active, peak
        with lock:
            active += 1
            peak = max(peak, active)
            if active >= 8:
                eight_running.set()
        release.wait(2)
        with lock:
            active -= 1
        return _fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", gated_summary)
    c = _client()
    _add_key(c)
    _add_file_entries(c, tmp_path, 16)
    try:
        started = c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": True})
        assert started.status_code == 200
        run_id = started.json()["run"]["id"]
        assert eight_running.wait(2)
    finally:
        release.set()
    run = _wait(c, run_id)
    assert run["status"] == "completed"
    assert run["parallel_llm"] is True
    assert run["counts"]["ok"] == 16
    assert peak == 8


def test_parallel_cancellation_and_auth_halt_handling(tmp_path, monkeypatch):
    started = threading.Event()

    def waiting_summary(text, kind, targets, provider, **kwargs):
        cancel = kwargs.get("cancel")
        started.set()
        deadline = time.time() + 3
        while cancel is not None and not cancel.is_set() and time.time() < deadline:
            time.sleep(0.01)
        if cancel is not None and cancel.is_set():
            raise Cancelled("cancelled by user")
        return _fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", waiting_summary)
    c = _client()
    _add_key(c)
    _add_file_entries(c, tmp_path, 12)
    run = c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": True}).json()["run"]
    assert started.wait(2)
    assert c.post(f"/api/plugins/condensekit/runs/{run['id']}/cancel").status_code == 200
    done = _wait(c, run["id"])
    assert done["status"] == "cancelled"
    assert done["counts"]["cancelled"] == 12

    c.post("/api/plugins/condensekit/batch/clear")
    _add_key(c)

    def auth_failure(*args, **kwargs):
        raise ModelAuthError("bad key", status=401)

    monkeypatch.setattr(runner_module, "summarize", auth_failure)
    _add_file_entries(c, tmp_path, 20)
    started_run = c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": True})
    assert started_run.status_code == 200
    failed = _wait(c, started_run.json()["run"]["id"])
    assert failed["status"] == "failed"
    assert "Authentication" in failed["fatal"]
    assert failed["counts"]["failed"] >= 1
    assert failed["counts"]["cancelled"] >= 1


def test_parallel_same_source_and_research_trees_stay_exclusive(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", _fake_summary)
    fetch_active = 0
    fetch_peak = 0
    fetch_lock = threading.Lock()

    def slow_fetch(url, **kwargs):
        nonlocal fetch_active, fetch_peak
        with fetch_lock:
            fetch_active += 1
            fetch_peak = max(fetch_peak, fetch_active)
        time.sleep(0.03)
        with fetch_lock:
            fetch_active -= 1
        return WebPage(title="Page", text="page body")

    monkeypatch.setattr(runner_module, "fetch_web", slow_fetch)
    c = _client()
    _add_key(c)
    out = tmp_path / "out"
    out.mkdir()
    entry = {
        "operation": "summarize",
        "sources": [{"kind": "url", "url": "https://example.test/article"}],
        "targets": ["5x", "10x"],
        "destination": str(out),
    }
    assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry}).status_code == 200
    run = _wait(
        c,
        c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": True}).json()["run"]["id"],
    )
    assert run["status"] == "completed"
    assert run["counts"]["ok"] == 2
    assert fetch_peak == 1

    stub = tmp_path / "hermes-stub"
    stub.write_text(
        "#!/usr/bin/env python3\n"
        "import os,re,sys\n"
        "prompt=sys.stdin.read()\n"
        "m=re.search(r'Write the final report to exactly (.+?\\.md)\\.', prompt)\n"
        "assert m, prompt\n"
        "path=m.group(1)\n"
        "os.makedirs(os.path.dirname(path), exist_ok=True)\n"
        "open(path,'w').write('## Executive Summary\\n\\nUnique result.\\n')\n"
    )
    stub.chmod(0o755)
    assert c.put("/api/plugins/condensekit/settings", json={"hermes_command": str(stub)}).status_code == 200
    c.post("/api/plugins/condensekit/batch/clear")
    sources = []
    for index in range(4):
        folder = tmp_path / f"src-{index}"
        folder.mkdir()
        source = folder / "note.txt"
        source.write_text(f"evidence {index}")
        sources.append({"kind": "file", "path": str(source)})
    research_entry = {
        "operation": "research",
        "sources": sources,
        "instructions": "Investigate",
        "destination": str(out),
    }
    assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": research_entry}).status_code == 200
    research_run = _wait(
        c,
        c.post("/api/plugins/condensekit/batch/run", json={"parallel_llm": True}).json()["run"]["id"],
        timeout=10,
    )
    assert research_run["status"] == "completed", research_run
    assert research_run["counts"]["ok"] == 4
    reports = [item["report_path"] for item in research_run["items"]]
    assert len(set(reports)) == 4
    assert all(item["outputs"] for item in research_run["items"])
