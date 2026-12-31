import json
import os
import threading
import time
from pathlib import Path

from condensekit_plugin import runner as runner_module
from condensekit_plugin.config import PROVIDER_SECRET_ENVS
from condensekit_plugin.engine import SummaryResult
from condensekit_plugin.errors import ModelAuthError
from tests.fakes import FakeDashboardServices, FakeServices, make_client


def _env_capture_stub(tmp_path, env_file):
    import stat
    stub = tmp_path / "env-capture-stub"
    stub.write_text(
        "#!/usr/bin/env python3\n"
        "import json, os, re, sys\n"
        f"open({str(env_file)!r}, 'w').write(json.dumps(dict(os.environ)))\n"
        "prompt = sys.stdin.read()\n"
        "m = re.search(r'Write the final report to exactly (.+?\\.md)\\.', prompt)\n"
        "assert m, prompt\n"
        "path = m.group(1)\n"
        "os.makedirs(os.path.dirname(path), exist_ok=True)\n"
        "open(path, 'w').write('## 4. Bottom line\\n\\nCaptured result.\\n')\n"
    )
    stub.chmod(stub.stat().st_mode | stat.S_IXUSR)
    return stub


def _run_analysis_with_stub(c, tmp_path, stub):
    out = tmp_path / "out"
    out.mkdir()
    source = tmp_path / "Note.txt"
    source.write_text("evidence")
    entry = {
        "operation": "analyze",
        "sources": [{"kind": "file", "path": str(source)}],
        "destination": str(out),
    }
    assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry}).status_code == 200
    assert c.put("/api/plugins/condensekit/settings", json={"hermes_command": str(stub)}).status_code == 200
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait_run(c, started.json()["run"]["id"], timeout=10)
    assert run["status"] == "completed", run
    return run


def test_delegated_child_env_uses_process_env_with_serving_profile(tmp_path, monkeypatch):
    env_file = tmp_path / "child-env.json"
    stub = _env_capture_stub(tmp_path, env_file)
    monkeypatch.setenv("HERMES_YOLO_MODE", "1")
    monkeypatch.setenv("HERMES_ACCEPT_HOOKS", "1")
    monkeypatch.setenv("HERMES_ACP_AUTO_APPROVE", "1")
    monkeypatch.setenv("UNRELATED_SECRET_TOKEN", "must-not-leak")
    services = FakeServices(home=str(tmp_path / "serving-profile"))
    c = make_client(FakeDashboardServices(services))
    _run_analysis_with_stub(c, tmp_path, stub)
    child_env = json.loads(env_file.read_text())
    assert child_env["HERMES_HOME"] == str(services.profile_home)
    assert child_env.get("PATH") == os.environ.get("PATH")
    assert child_env.get("HOME") == os.environ.get("HOME")
    for forbidden in ("HERMES_YOLO_MODE", "HERMES_ACCEPT_HOOKS", "HERMES_ACP_AUTO_APPROVE", "UNRELATED_SECRET_TOKEN"):
        assert forbidden not in child_env
    assert services.process_env_calls == [()]


def test_delegated_child_env_uses_profile_home_when_process_env_missing(tmp_path, monkeypatch):
    env_file = tmp_path / "child-env.json"
    stub = _env_capture_stub(tmp_path, env_file)
    monkeypatch.setenv("PATH", "/custom/bin:/usr/bin")
    monkeypatch.setenv("HOME", "/custom/home")
    monkeypatch.setenv("LANG", "en_US.UTF-8")
    monkeypatch.setenv("HERMES_YOLO_MODE", "1")
    monkeypatch.setenv("HERMES_ACCEPT_HOOKS", "1")
    monkeypatch.setenv("HERMES_ACP_AUTO_APPROVE", "1")
    monkeypatch.setenv("UNRELATED_SECRET_TOKEN", "must-not-leak")
    monkeypatch.setenv("CONDENSEKIT_OPENROUTER_API_KEY", "sk-env-secret")
    services = FakeServices(home=str(tmp_path / "profile-home"), process_env_enabled=False)
    c = make_client(FakeDashboardServices(services))
    _run_analysis_with_stub(c, tmp_path, stub)
    child_env = json.loads(env_file.read_text())
    assert child_env["HERMES_HOME"] == str(services.profile_home)
    assert child_env["PATH"] == "/custom/bin:/usr/bin"
    assert child_env["HOME"] == "/custom/home"
    assert child_env["LANG"] == "en_US.UTF-8"
    for forbidden in (
        "HERMES_YOLO_MODE", "HERMES_ACCEPT_HOOKS", "HERMES_ACP_AUTO_APPROVE",
        "UNRELATED_SECRET_TOKEN", "CONDENSEKIT_OPENROUTER_API_KEY",
    ):
        assert forbidden not in child_env
    assert services.process_env_calls == []


def client():
    return make_client()


def add_key(c, provider="openrouter", key="sk-test-secret"):
    r = c.put("/api/plugins/condensekit/settings", json={"providers": {provider: {"api_key": key}}})
    assert r.status_code == 200, r.text


def wait_run(c, run_id, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        r = c.get(f"/api/plugins/condensekit/runs/{run_id}")
        assert r.status_code == 200
        run = r.json()
        if run["status"] != "running":
            return run
        time.sleep(0.02)
    raise AssertionError("run did not finish")


def fake_summary(text, kind, targets, provider, **kwargs):
    out = []
    for tag in targets:
        out.append(SummaryResult(tag, f"# Summary\n\nShort {tag}.\n", 100, 10, 3, 1, 1, True))
    return out


def test_settings_never_return_or_log_keys_and_preserve_unedited_fields(tmp_path):
    c = client()
    add_key(c)
    r = c.put("/api/plugins/condensekit/settings", json={"last_web_url": "https://example.test/x", "context_window_tokens": 64000})
    assert r.status_code == 200
    public = c.get("/api/plugins/condensekit/settings").json()
    assert "sk-test-secret" not in str(public)
    assert public["providers"]["openrouter"]["api_key_present"] is True
    assert public["providers"]["openrouter"]["api_key_masked"].endswith("cret")
    assert public["last_web_url"] == "https://example.test/x"
    add_key(c, key="sk-rotated-secret")
    assert c.get("/api/plugins/condensekit/settings").json()["context_window_tokens"] == 64000
    assert c.get("/api/plugins/condensekit/settings").json()["last_web_url"] == "https://example.test/x"
    # Reveal was removed: keys are write-only and stored in Hermes profile secrets.
    assert c.post("/api/plugins/condensekit/settings/reveal", json={"target": "openrouter"}).status_code == 404
    services = c.dashboard_services.services  # type: ignore[attr-defined]
    stored = json.dumps(services.settings.values)
    assert "sk-rotated-secret" not in stored and "sk-test-secret" not in stored
    assert services.secrets.values[PROVIDER_SECRET_ENVS["openrouter"]] == "sk-rotated-secret"
    # Validation failure keeps the prior good value.
    bad = c.put("/api/plugins/condensekit/settings", json={"providers": {"openrouter": {"model_id": "bare"}}})
    assert bad.status_code == 422 or bad.status_code == 400
    assert c.get("/api/plugins/condensekit/settings").json()["providers"]["openrouter"]["model_id"] == "z-ai/glm-5.3-flash"
    # Clearing a key deletes it from secret storage.
    cleared = c.put(
        "/api/plugins/condensekit/settings",
        json={"providers": {"openrouter": {"api_key": "", "clear_api_key": True}}},
    )
    assert cleared.status_code == 200
    assert cleared.json()["providers"]["openrouter"]["api_key_present"] is False
    assert PROVIDER_SECRET_ENVS["openrouter"] not in services.secrets.values


def test_batch_summary_writes_new_file_is_idempotent_and_keeps_source(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    add_key(c)
    source = tmp_path / "report.md"
    source.write_text("# Original\n\nSome source text here.\n")
    entry = {"operation": "summarize", "sources": [{"kind": "file", "path": str(source)}], "targets": ["5x", "100w"]}
    r = c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    assert r.status_code == 200, r.text
    batch = r.json()["batch"]
    assert batch["revision"] == 1 and len(batch["entries"]) == 1
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait_run(c, started.json()["run"]["id"])
    assert run["status"] == "completed"
    assert run["counts"] == {"total": 2, "ok": 2, "skipped": 0, "failed": 0, "cancelled": 0}
    assert (tmp_path / "report.5x.md").read_text().startswith("# Summary")
    assert (tmp_path / "report.100w.md").exists()
    assert source.read_text() == "# Original\n\nSome source text here.\n"
    # Re-adding the same output: existing outputs skip, no overwrite.
    (tmp_path / "report.5x.md").write_text("user edited")
    c.post("/api/plugins/condensekit/batch/clear")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    started = c.post("/api/plugins/condensekit/batch/run")
    run = wait_run(c, started.json()["run"]["id"])
    assert run["counts"]["skipped"] == 2
    assert (tmp_path / "report.5x.md").read_text() == "user edited"


def test_batch_run_limits_to_selected_entries(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    add_key(c)
    a = tmp_path / "a.md"
    b = tmp_path / "b.md"
    a.write_text("alpha content")
    b.write_text("beta content")
    added_a = c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(a)}], "targets": ["5x"]}},
    )
    added_b = c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(b)}], "targets": ["5x"]}},
    )
    assert added_a.status_code == 200 and added_b.status_code == 200
    a_id = added_a.json()["added"][0]["id"]
    b_id = added_b.json()["added"][0]["id"]

    started = c.post("/api/plugins/condensekit/batch/run", json={"entry_ids": [a_id]})
    assert started.status_code == 200, started.text
    run = wait_run(c, started.json()["run"]["id"])
    assert run["status"] == "completed"
    assert run["counts"] == {"total": 1, "ok": 1, "skipped": 0, "failed": 0, "cancelled": 0}
    assert (tmp_path / "a.5x.md").exists()
    assert not (tmp_path / "b.5x.md").exists()
    batch = c.get("/api/plugins/condensekit/bootstrap").json()["batch"]
    assert [entry["id"] for entry in batch["entries"]] == [a_id, b_id]

    assert c.post("/api/plugins/condensekit/batch/run", json={"entry_ids": []}).status_code == 422
    assert c.post("/api/plugins/condensekit/batch/run", json={"entry_ids": "bad"}).status_code == 422
    assert c.post("/api/plugins/condensekit/batch/run", json={"entry_ids": ["missing"]}).status_code == 422


def test_mixed_batch_folder_overlap_dedupes_and_bad_file_is_isolated(tmp_path, monkeypatch):
    calls = []

    def counting_summary(text, kind, targets, provider, **kwargs):
        calls.append(targets)
        return fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", counting_summary)
    c = client()
    add_key(c)
    folder = tmp_path / "docs"
    folder.mkdir()
    (folder / "a.txt").write_text("alpha content")
    (folder / "b.txt").write_text("beta content")
    (folder / "data.json").write_text("{}")
    entry = {"operation": "summarize", "sources": [{"kind": "folder", "path": str(folder)}], "targets": ["10x"]}
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(folder / "a.txt")}], "targets": ["10x"]}})
    started = c.post("/api/plugins/condensekit/batch/run")
    run = wait_run(c, started.json()["run"]["id"])
    statuses = [(i["source_display"], i["status"], i["message"]) for i in run["items"]]
    assert ("a.txt", "ok") in [(x[0], x[1]) for x in statuses]
    assert any(x[0] == "a.txt" and x[1] == "skipped" and "Duplicate" in x[2] for x in statuses)
    assert len(calls) == 2
    assert not (folder / "data.json.10x.md").exists()


def test_authentication_failure_halts_remaining_batch(tmp_path, monkeypatch):
    calls = []

    def auth_fail(*args, **kwargs):
        calls.append(1)
        raise ModelAuthError("bad key", status=401)

    monkeypatch.setattr(runner_module, "summarize", auth_fail)
    c = client()
    add_key(c)
    p = tmp_path / "x.txt"
    p.write_text("text")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p)}], "targets": ["5x", "10x"]}})
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "failed"
    assert "Authentication" in run["fatal"]
    assert len(calls) == 1
    assert run["items"][0]["status"] == "error"
    assert run["items"][1]["status"] == "cancelled"


def test_batch_requires_key_and_allows_queue_edits_during_active_run(tmp_path, monkeypatch):
    c = client()
    p = tmp_path / "x.txt"
    p.write_text("text")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p)}], "targets": ["5x"]}})
    r = c.post("/api/plugins/condensekit/batch/run")
    assert r.status_code == 422
    add_key(c)
    gate = __import__("threading").Event()

    def slow(*args, **kwargs):
        gate.wait(2)
        return fake_summary(*args, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", slow)
    run = c.post("/api/plugins/condensekit/batch/run").json()["run"]
    added = c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p)}], "targets": ["10x"]}},
    )
    assert added.status_code == 200
    added_id = added.json()["added"][0]["id"]
    patched = c.patch(
        f"/api/plugins/condensekit/batch/entries/{added_id}",
        json={"operation": "translate", "language": "en"},
    )
    assert patched.status_code == 200
    assert patched.json()["entry"]["operation"] == "translate"
    ids = list(reversed([entry["id"] for entry in patched.json()["batch"]["entries"]]))
    assert c.post("/api/plugins/condensekit/batch/reorder", json={"ids": ids}).status_code == 200
    assert c.delete(f"/api/plugins/condensekit/batch/entries/{added_id}").status_code == 200
    # The running batch was snapshotted before these edits and keeps its original work.
    c.post(f"/api/plugins/condensekit/runs/{run['id']}/cancel")
    gate.set()
    finished = wait_run(c, run["id"])
    assert finished["status"] in {"completed", "cancelled"}
    assert (tmp_path / "x.5x.md").exists()
    assert not (tmp_path / "x.10x.md").exists()


def test_queue_operations_never_change_active_run_snapshot(tmp_path, monkeypatch):
    calls = []

    def slow(text, kind, targets, provider, **kwargs):
        calls.append(list(targets))
        return fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", slow)
    c = client()
    add_key(c)
    p1 = tmp_path / "one.txt"
    p2 = tmp_path / "two.txt"
    p1.write_text("one")
    p2.write_text("two")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p1)}], "targets": ["5x"]}})
    first_id = c.get("/api/plugins/condensekit/batch").json()["entries"][0]["id"]
    gate = __import__("threading").Event()
    original_slow = slow

    def gated(*args, **kwargs):
        gate.wait(2)
        return original_slow(*args, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", gated)
    run = c.post("/api/plugins/condensekit/batch/run").json()["run"]
    # Add, edit and clear while the run is active. Snapshot already has p1 @5x only.
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p2)}], "targets": ["20x"]}})
    c.patch(f"/api/plugins/condensekit/batch/entries/{first_id}", json={"targets": ["10x"]})
    c.post("/api/plugins/condensekit/batch/clear")
    gate.set()
    finished = wait_run(c, run["id"])
    assert finished["status"] == "completed"
    assert finished["items"][0]["targets"] == ["5x"]
    assert (tmp_path / "one.5x.md").exists()
    assert not (tmp_path / "one.10x.md").exists()
    assert not (tmp_path / "two.20x.md").exists()
    assert c.get("/api/plugins/condensekit/batch").json()["entries"] == []


def test_research_without_app_key_uses_stub_child_and_copies_verified_report(tmp_path):
    import stat
    stub = tmp_path / "hermes-stub"
    stub.write_text(
        "#!/usr/bin/env python3\n"
        "import os,re,sys\n"
        "prompt=sys.stdin.read()\n"
        "m=re.search(r'Write the final report to exactly (.+?\\.md)\\.', prompt)\n"
        "assert m, prompt\n"
        "path=m.group(1)\n"
        "os.makedirs(os.path.dirname(path), exist_ok=True)\n"
        "open(path,'w').write('## Executive Summary\\n\\nThe verified result.\\n')\n"
    )
    stub.chmod(stub.stat().st_mode | stat.S_IXUSR)
    c = client()
    assert c.put("/api/plugins/condensekit/settings", json={"hermes_command": str(stub)}).status_code == 200
    source = tmp_path / "source.txt"
    source.write_text("primary material")
    out = tmp_path / "out"
    out.mkdir()
    entry = {
        "operation": "research",
        "sources": [{"kind": "file", "path": str(source)}],
        "instructions": "Investigate the important question",
        "destination": str(out),
    }
    assert c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry}).status_code == 200
    started = c.post("/api/plugins/condensekit/batch/run")
    assert started.status_code == 200, started.text
    run = wait_run(c, started.json()["run"]["id"], timeout=10)
    assert run["status"] == "completed", run
    item = run["items"][0]
    assert item["status"] == "ok"
    assert "The verified result." in item["summary_excerpt"]
    copy = Path(item["outputs"][0])
    report = Path(item["report_path"])
    assert copy.read_text().count("Executive Summary") == 1
    assert copy.parent == out and report.is_file()
    assert str(report).startswith(str(tmp_path / "research"))
    # A second identical run never overwrites the first audit tree or deliverable.
    started = c.post("/api/plugins/condensekit/batch/run")
    run2 = wait_run(c, started.json()["run"]["id"], timeout=10)
    assert run2["status"] == "completed"
    assert run2["items"][0]["outputs"] != item["outputs"]


def test_analysis_stub_writes_copy_and_skips_existing(tmp_path):
    import stat
    stub = tmp_path / "hermes-analysis-stub"
    stub.write_text(
        "#!/usr/bin/env python3\n"
        "import os,re,sys\n"
        "prompt=sys.stdin.read()\n"
        "m=re.search(r'Write the final report to exactly (.+?\\.md)\\.', prompt)\n"
        "assert m, prompt\n"
        "path=m.group(1)\n"
        "os.makedirs(os.path.dirname(path), exist_ok=True)\n"
        "open(path,'w').write('## 4. Bottom line\\n\\nAssessed result.\\n')\n"
    )
    stub.chmod(stub.stat().st_mode | stat.S_IXUSR)
    c = client()
    assert c.put("/api/plugins/condensekit/settings", json={"hermes_command": str(stub)}).status_code == 200
    out = tmp_path / "out"
    out.mkdir()
    source = tmp_path / "Field Note.txt"
    source.write_text("evidence")
    entry = {
        "operation": "analyze", "sources": [{"kind": "file", "path": str(source)}],
        "destination": str(out),
    }
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": entry})
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"], timeout=10)
    assert run["status"] == "completed", run
    item = run["items"][0]
    assert item["status"] == "ok", item
    copy = out / "Field Note.analysis.md"
    assert copy.read_text().count("Assessed result") == 1
    assert Path(item["report_path"]).name == "report.md"
    assert "field-note-analysis" in str(item["report_path"])
    # Existing copy skips before launching another child.
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"], timeout=10)
    assert run["items"][0]["status"] == "skipped"

def test_corrupt_config_is_exposed_for_explicit_reset_not_overwritten(tmp_path):
    import os
    from pathlib import Path as _Path
    config = _Path(os.environ["CONDENSEKIT_CONFIG_PATH"])
    config.parent.mkdir(parents=True)
    config.write_text("{not json")
    c = client()
    boot = c.get("/api/plugins/condensekit/bootstrap")
    assert boot.status_code == 200
    assert "Cannot read configuration" in boot.json()["config_error"]
    assert config.read_text() == "{not json"
    blocked = c.put("/api/plugins/condensekit/settings", json={"context_window_tokens": 60000})
    assert blocked.status_code == 400
    assert config.read_text() == "{not json"
    reset = c.post("/api/plugins/condensekit/settings/reset")
    assert reset.status_code == 200
    assert reset.json()["config_error"] == ""
    assert c.get("/api/plugins/condensekit/bootstrap").json()["config_error"] == ""


def test_second_backend_runner_lease_refuses_start(tmp_path, monkeypatch):
    import fcntl

    from condensekit_plugin.paths import data_dir

    c = client()
    add_key(c)
    p = tmp_path / "x.txt"
    p.write_text("text")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p)}], "targets": ["5x"]}})
    lock = open(data_dir() / "runner.lock", "a+")
    fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    try:
        refused = c.post("/api/plugins/condensekit/batch/run")
        assert refused.status_code == 409
        assert refused.json()["detail"]["code"] == "busy"
    finally:
        fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
        lock.close()


def test_cancelled_run_keeps_completed_outputs_and_marks_later_items(tmp_path, monkeypatch):
    from condensekit_plugin.errors import Cancelled

    calls = []

    def cancelling(text, kind, targets, provider, **kwargs):
        calls.append(1)
        cancel = kwargs.get("cancel")
        deadline = time.time() + 2
        while cancel is not None and not cancel.is_set() and time.time() < deadline:
            time.sleep(0.01)
        if cancel is not None and cancel.is_set():
            raise Cancelled("cancelled by user")
        return fake_summary(text, kind, targets, provider, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", cancelling)
    c = client()
    add_key(c)
    p = tmp_path / "x.txt"
    p.write_text("text")
    c.post("/api/plugins/condensekit/batch/entries", json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(p)}], "targets": ["5x", "10x"]}})
    run = c.post("/api/plugins/condensekit/batch/run").json()["run"]
    deadline = time.time() + 2
    while not calls and time.time() < deadline:
        time.sleep(0.01)
    assert calls
    c.post(f"/api/plugins/condensekit/runs/{run['id']}/cancel")
    done = wait_run(c, run["id"])
    assert done["status"] == "cancelled"
    assert done["items"][0]["status"] == "cancelled"
    assert done["items"][1]["status"] == "cancelled"
    assert not (tmp_path / "x.5x.md").exists()


def test_logs_are_redacted(tmp_path):
    c = client()
    add_key(c, key="sk-unique-secret-value")
    # Produce an ERROR log containing the secret text, then confirm redaction.
    import logging
    logging.getLogger("condensekit").error("accidental sk-unique-secret-value Bearer abc123")
    lines = c.get("/api/plugins/condensekit/logs").json()["lines"]
    assert any("accidental" in line["text"] for line in lines)
    assert "sk-unique-secret-value" not in str(lines)
    assert "abc123" not in str(lines)


def test_logs_restore_recent_file_lines_after_restart(tmp_path):
    from condensekit_plugin import logging_setup

    log_file = tmp_path / "restored.log"
    log_file.write_text(
        "2026-12-30 20:43:40 INFO Task added entry=e1 operation=summarize\n"
        "2026-12-30 20:43:41 ERROR job @5x ERROR failed\n",
        encoding="utf-8",
    )
    logging_setup.reset_log_memory()
    logging_setup.configure_logging(log_file)
    lines = logging_setup.recent_logs(0, 10)
    assert [line["text"] for line in lines] == [
        "Task added entry=e1 operation=summarize",
        "job @5x ERROR failed",
    ]
    assert lines[1]["status"] == "ERROR"


def test_batch_run_logs_lifecycle_events(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    add_key(c)
    source = tmp_path / "logged.md"
    source.write_text("alpha content")
    c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(source)}], "targets": ["5x"]}},
    )
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    texts = [line["text"] for line in c.get("/api/plugins/condensekit/logs").json()["lines"]]
    joined = "\n".join(texts)
    assert "Task added entry=" in joined
    assert "Batch run requested tasks=1" in joined
    assert f"Run {run['id']} START" in joined
    assert "@5x START operation=summarize" in joined
    assert "source ready kind=markdown chars=13" in joined
    assert "@5x finished status=ok" in joined
    assert f"Run {run['id']} @all OK" in joined


def test_batch_run_emits_progress_events(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    add_key(c)
    source = tmp_path / "x.txt"
    source.write_text("text")
    c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(source)}], "targets": ["5x"]}},
    )
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    services = c.dashboard_services.services  # type: ignore[attr-defined]
    deadline = time.time() + 2
    while time.time() < deadline:
        payloads = [payload for name, payload in services.events.events if name == "batch.changed"]
        if any(
            payload["run_id"] == run["id"]
            and payload["status"] == "completed"
            and payload["counts"]["ok"] == 1
            for payload in payloads
        ):
            break
        time.sleep(0.01)
    else:  # pragma: no cover - only fails when no completion event is emitted
        raise AssertionError("batch.changed completion event was not emitted")
    assert payloads
    for payload in payloads:
        assert {"run_id", "status", "counts"} <= set(payload)


def test_batch_run_survives_event_emitter_failure(tmp_path, monkeypatch):
    monkeypatch.setattr(runner_module, "summarize", fake_summary)
    c = client()
    add_key(c)
    services = c.dashboard_services.services  # type: ignore[attr-defined]

    def failing_emit(event, payload=None):
        raise RuntimeError("no connected clients")

    services.events.emit = failing_emit
    source = tmp_path / "x.txt"
    source.write_text("text")
    c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(source)}], "targets": ["5x"]}},
    )
    run = wait_run(c, c.post("/api/plugins/condensekit/batch/run").json()["run"]["id"])
    assert run["status"] == "completed"
    assert (tmp_path / "x.5x.md").exists()


def test_retry_failed_and_start_return_busy_while_run_is_active(tmp_path, monkeypatch):
    gate = threading.Event()

    def slow(*args, **kwargs):
        gate.wait(3)
        return fake_summary(*args, **kwargs)

    monkeypatch.setattr(runner_module, "summarize", slow)
    c = client()
    add_key(c)
    source = tmp_path / "x.txt"
    source.write_text("text")
    c.post(
        "/api/plugins/condensekit/batch/entries",
        json={"entry": {"operation": "summarize", "sources": [{"kind": "file", "path": str(source)}], "targets": ["5x"]}},
    )
    run = c.post("/api/plugins/condensekit/batch/run").json()["run"]
    retry = c.post(f"/api/plugins/condensekit/runs/{run['id']}/retry-failed")
    assert retry.status_code == 409
    assert retry.json()["detail"]["code"] == "busy"
    second = c.post("/api/plugins/condensekit/batch/run")
    assert second.status_code == 409
    assert second.json()["detail"]["code"] == "busy"
    gate.set()
    done = wait_run(c, run["id"])
    assert done["status"] == "completed"


def test_child_env_strips_bypass_vars_from_custom_process_env(tmp_path):
    from condensekit_plugin.service import Service

    services = FakeServices(home=str(tmp_path / "profile"))

    def process_env(keep):
        return {
            "PATH": "/custom/bin",
            "HERMES_HOME": "/profile/from-process-env",
            "HERMES_YOLO_MODE": "1",
            "HERMES_ACP_AUTO_APPROVE": "1",
        }

    services.process_env = process_env
    env = Service(services)._child_env()
    assert env["HERMES_HOME"] == "/profile/from-process-env"
    assert "HERMES_YOLO_MODE" not in env
    assert "HERMES_ACP_AUTO_APPROVE" not in env


def test_child_env_falls_back_to_profile_home_when_process_env_fails(tmp_path):
    from condensekit_plugin.service import Service

    services = FakeServices(home=str(tmp_path / "profile"))

    def process_env(keep):
        raise RuntimeError("process env unavailable")

    services.process_env = process_env
    env = Service(services)._child_env()
    assert env["HERMES_HOME"] == str(services.profile_home)
