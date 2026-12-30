import os
import stat
import threading
import time
from pathlib import Path

from condensekit_plugin.hermes_delegate import (
    APPROVAL_BYPASS_ENV,
    build_analysis_prompt,
    build_research_prompt,
    extract_report_summary,
    minimal_profile_env,
    research_slug,
    run_hermes,
)


def stub(tmp_path, body):
    path = tmp_path / "stub-hermes"
    path.write_text("#!/usr/bin/env python3\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return str(path)


def test_prompt_contract_slug_and_summary():
    prompt = build_analysis_prompt(
        source_path=Path("/data/a.pdf"), source_kind="file", slug="a-analysis", deliverable=Path("/r/report.md")
    )
    assert "intelligence-analysis" in prompt and "/data/a.pdf" in prompt
    assert "primary evidence" in prompt and "starting point" in prompt
    assert "full collection authority" in prompt and "gap register" in prompt
    assert "Do not ask questions" in prompt and "assumptions" in prompt
    research = build_research_prompt(
        source_path=Path("/data/a.txt"), source_kind="capture", slug="s",
        deliverable=Path("/r/report.md"), instructions="Find facts",
    )
    assert "deep-research" in research and "Find facts" in research
    assert research_slug("Short but very important question", "a source", batched=True) == "short-but-very-important-question-a-source"
    assert research_slug("", "x") == "source"
    report = "# Report\n\n## 2. Executive Summary\n\nA useful finding.\n\n## 3. Detail\n\nMore."
    assert extract_report_summary(report) == "A useful finding."
    assert len(extract_report_summary("## Bottom line\n" + "x" * 2000)) == 900


def test_child_arguments_report_copy_and_session_hint(tmp_path):
    args_file = tmp_path / "args.txt"
    report = tmp_path / "research" / "08_report" / "report.md"
    copy = tmp_path / "out" / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    body = f"""
import os, sys, json
open({str(args_file)!r}, "w").write(json.dumps(sys.argv[1:]))
prompt = sys.stdin.read()
assert "source path here" in prompt
os.makedirs(os.path.dirname({str(report)!r}), exist_ok=True)
open({str(report)!r}, "w").write("## Bottom line\\n\\nVerified finding.\\n")
"""
    command = stub(tmp_path, body)
    result = run_hermes(
        command=command, prompt="source path here", report_path=report, copy_to=copy,
        cancel=None, label="test",
    )
    assert result.success, result.error
    assert copy.read_text().startswith("## Bottom line")
    args = __import__("json").loads(args_file.read_text())
    start = args.index("chat")
    assert args[start:start + 3] == ["chat", "--query-file", "-"]
    assert "--quiet" in args and "--oneshot" in args
    assert "--yolo" not in args
    assert args[args.index("--max-turns") + 1] == "200"
    assert "full" not in args  # full toolsets are the CLI default, never narrowed


def test_child_environment_scrubs_approval_bypass_vars(tmp_path, monkeypatch):
    env_file = tmp_path / "env.json"
    report = tmp_path / "research" / "08_report" / "report.md"
    copy = tmp_path / "out" / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    body = f"""
import json, os, sys
open({str(env_file)!r}, "w").write(json.dumps(dict(os.environ)))
sys.stdin.read()
os.makedirs(os.path.dirname({str(report)!r}), exist_ok=True)
open({str(report)!r}, "w").write("## Bottom line\\n\\nDone.\\n")
"""
    command = stub(tmp_path, body)
    monkeypatch.setenv("HERMES_YOLO_MODE", "1")
    monkeypatch.setenv("HERMES_ACCEPT_HOOKS", "1")
    monkeypatch.setenv("HERMES_IGNORE_RULES", "1")
    result = run_hermes(
        command=command, prompt="p", report_path=report, copy_to=copy, cancel=None, label="env",
    )
    assert result.success, result.error
    child_env = __import__("json").loads(env_file.read_text())
    assert "HERMES_YOLO_MODE" not in child_env
    assert "HERMES_ACCEPT_HOOKS" not in child_env
    assert "HERMES_IGNORE_RULES" not in child_env


def test_explicit_child_environment_is_used(tmp_path):
    env_file = tmp_path / "env.json"
    report = tmp_path / "r.md"
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    body = f"""
import json, os, sys
open({str(env_file)!r}, "w").write(json.dumps(dict(os.environ)))
sys.stdin.read()
os.makedirs(os.path.dirname({str(report)!r}), exist_ok=True)
open({str(report)!r}, "w").write("## Bottom line\\n\\nDone.\\n")
"""
    command = stub(tmp_path, body)
    result = run_hermes(
        command=command, prompt="p", report_path=report, copy_to=copy,
        cancel=None, label="env-explicit", env={"PATH": os.environ.get("PATH", ""), "HERMES_HOME": "/tmp/profile"},
    )
    assert result.success, result.error
    child_env = __import__("json").loads(env_file.read_text())
    assert child_env.get("HERMES_HOME") == "/tmp/profile"
    assert "HERMES_YOLO_MODE" not in child_env


def test_approval_denial_error_points_to_hermes_approval_configuration(tmp_path):
    report = tmp_path / "r.md"
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    command = stub(tmp_path, "import sys\nprint('Tool call denied: approval required by policy')\nsys.exit(3)\n")
    result = run_hermes(command=command, prompt="p", report_path=report, copy_to=copy, cancel=None, label="denied")
    assert not result.success
    assert "approval" in result.error.lower()
    assert "allowlist" in result.error.lower()


def test_nonzero_exit_and_missing_report_are_failures_with_tail(tmp_path):
    report = tmp_path / "report.md"
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    command = stub(tmp_path, "import sys\nprint('child says no')\nsys.exit(7)\n")
    result = run_hermes(command=command, prompt="p", report_path=report, copy_to=copy, cancel=None, label="x")
    assert not result.success
    assert "status 7" in result.error and "child says no" in result.error and "session browsing" in result.error
    command = stub(tmp_path, "print('finished with no report')\n")
    result = run_hermes(command=command, prompt="p", report_path=report, copy_to=copy, cancel=None, label="x")
    assert not result.success and "did not write" in result.error and not copy.exists()


def test_missing_command_fails_fast(tmp_path):
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    result = run_hermes(command=str(tmp_path / "no-such-hermes"), prompt="p", report_path=tmp_path / "r.md", copy_to=copy, cancel=None, label="x")
    assert not result.success and "missing or not executable" in result.error


def test_existing_copy_is_not_overwritten(tmp_path):
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    copy.write_text("mine")
    command = stub(tmp_path, "print('should not run')\n")
    result = run_hermes(command=command, prompt="p", report_path=tmp_path / "r.md", copy_to=copy, cancel=None, label="x")
    assert not result.success and "already exists" in result.error
    assert copy.read_text() == "mine"


def test_cancellation_terminates_child_process_group(tmp_path):
    report = tmp_path / "r.md"
    copy = tmp_path / "copy.md"
    copy.parent.mkdir(exist_ok=True)
    pid_file = tmp_path / "child.pid"
    body = f"""
import os, subprocess, sys, time
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"])
open({str(pid_file)!r}, "w").write(str(child.pid))
time.sleep(60)
"""
    command = stub(tmp_path, body)
    cancel = threading.Event()
    result_holder = {}

    def worker():
        result_holder["result"] = run_hermes(
            command=command, prompt="p", report_path=report, copy_to=copy,
            cancel=cancel, label="cancel",
        )

    thread = threading.Thread(target=worker)
    thread.start()
    deadline = time.time() + 3
    while not pid_file.exists() and time.time() < deadline:
        time.sleep(0.02)
    assert pid_file.exists()
    grandchild = int(pid_file.read_text())
    cancel.set()
    thread.join(timeout=10)
    assert not thread.is_alive()
    assert result_holder["result"].cancelled is True
    time.sleep(0.1)
    try:
        os.kill(grandchild, 0)
    except ProcessLookupError:
        pass
    else:  # pragma: no cover - only fails if process-group kill is broken
        os.kill(grandchild, 9)
        raise AssertionError("grandchild survived process-group cancellation")


def test_minimal_profile_env_keeps_runtime_allowlist_and_serving_home(monkeypatch):
    monkeypatch.setenv("PATH", "/custom/bin")
    monkeypatch.setenv("HOME", "/custom/home")
    monkeypatch.setenv("LANG", "C.UTF-8")
    monkeypatch.setenv("HERMES_HOME", "/ambient/home")
    monkeypatch.setenv("HERMES_YOLO_MODE", "1")
    monkeypatch.setenv("HERMES_ACP_AUTO_APPROVE", "1")
    monkeypatch.setenv("UNRELATED_SECRET_TOKEN", "must-not-leak")
    env = minimal_profile_env("/profiles/work")
    assert env["PATH"] == "/custom/bin"
    assert env["HOME"] == "/custom/home"
    assert env["LANG"] == "C.UTF-8"
    assert env["HERMES_HOME"] == "/profiles/work"
    assert "HERMES_YOLO_MODE" not in env
    assert "HERMES_ACP_AUTO_APPROVE" not in env
    assert "UNRELATED_SECRET_TOKEN" not in env
    assert "HERMES_ACP_AUTO_APPROVE" in APPROVAL_BYPASS_ENV


def test_minimal_profile_env_none_does_not_inherit_ambient_hermes_home(monkeypatch):
    monkeypatch.setenv("PATH", "/custom/bin")
    monkeypatch.setenv("HERMES_HOME", "/ambient/home")
    env = minimal_profile_env(None)
    assert env["PATH"] == "/custom/bin"
    assert "HERMES_HOME" not in env
