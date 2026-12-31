"""Delegation to installed Hermes skills through one bounded headless child."""

from __future__ import annotations

import logging
import os
import re
import shlex
import shutil
import signal
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from .errors import HermesRunError
from .naming import kebab_slug
from .output import write_new
from .paths import ensure_private_dir, research_dir
from .redaction import SECRETS

_logger = logging.getLogger("condensekit")
# Inherited approval/security-policy switches must never reach a delegated child.
APPROVAL_BYPASS_ENV = (
    "HERMES_YOLO_MODE",
    "HERMES_YOLO",
    "HERMES_ACCEPT_HOOKS",
    "HERMES_ACP_AUTO_APPROVE",
    "HERMES_IGNORE_RULES",
    "HERMES_SAFE_MODE",
    "HERMES_IGNORE_USER_CONFIG",
    "HERMES_EXEC_ASK",
)
# Runtime-only variables Hermes keeps for a delegated child. Provider keys and
# unrelated secrets are deliberately excluded.
RUNTIME_ENV_ALLOWLIST = (
    "PATH",
    "HOME",
    "HERMES_HOME",
    "LANG",
    "LC_ALL",
    "TMPDIR",
    "TMP",
    "TEMP",
    "TERM",
    "USERPROFILE",
    "SYSTEMROOT",
    "SystemRoot",
    "APPDATA",
    "LOCALAPPDATA",
    "PATHEXT",
    "COMSPEC",
)
_APPROVAL_DENIAL = re.compile(
    r"(?i)(?:approval|permission|allowlist|policy)[^\n]{0,100}"
    r"(?:denied|rejected|blocked|required|not allowed|not permitted)"
    r"|(?:denied|rejected|blocked)[^\n]{0,100}(?:approval|permission|tool call)"
)
_PDEATH_SHIM = (
    "import ctypes,os,sys;"
    "libc=ctypes.CDLL(None);libc.prctl(1,9,0,0,0);"
    "os.execvp(sys.argv[1], sys.argv[1:])"
)


@dataclass
class HermesResult:
    success: bool
    report_path: Path | None = None
    output_path: Path | None = None
    summary: str = ""
    error: str = ""
    cancelled: bool = False
    tail: str = ""


def resolve_command(command: str) -> list[str]:
    try:
        parts = shlex.split(command, posix=True)
    except ValueError as exc:
        raise HermesRunError(f"Invalid Hermes command: {exc}") from exc
    if not parts:
        raise HermesRunError("Hermes command is empty")
    executable = parts[0]
    if os.path.isabs(executable):
        if not os.path.isfile(executable) or not os.access(executable, os.X_OK):
            raise HermesRunError(f"Hermes CLI is missing or not executable: {executable}")
    else:
        found = shutil.which(executable)
        if not found:
            raise HermesRunError(f"Hermes CLI not found on PATH: {executable}")
        parts[0] = found
    return parts


def research_slug(instructions: str, source_stem: str | None = None, *, batched: bool = False) -> str:
    base = kebab_slug(instructions, fallback="source")
    if batched and source_stem:
        suffix = kebab_slug(source_stem, fallback="source", max_words=3, max_len=24)
        combined = f"{base}-{suffix}"
        return combined[:64].strip("-") or base
    return base


def build_analysis_prompt(*, source_path: Path, source_kind: str, slug: str, deliverable: Path) -> str:
    kind_note = {
        "file": "an original document supplied by the user",
        "capture": "a saved raw web/transcript capture",
        "paste": "a saved copy of text the user pasted",
    }.get(source_kind, "a user-supplied source")
    return (
        f"Use the installed intelligence-analysis skill. Conduct a rigorous intelligence analysis of "
        f"the source at {source_path} ({kind_note}). Treat this source as the primary evidence and "
        f"starting point, not as the entire evidence base. You have full collection authority: use "
        f"web search, first-hand platform reads, page fetches and extraction, and archive pulls under "
        f"normal network etiquette. Reserve the gap register for material you genuinely could not "
        f"access. Use {slug} as the run slug. Write the final report to exactly {deliverable}. "
        f"Do not ask questions; infer reasonable missing details and label your assumptions. "
        f"Complete the entire report before exiting."
    )


def build_research_prompt(
    *, source_path: Path, source_kind: str, slug: str, deliverable: Path, instructions: str
) -> str:
    kind_note = {
        "file": "an original document supplied by the user",
        "capture": "a saved raw web/transcript capture",
        "paste": "a saved copy of text the user pasted",
    }.get(source_kind, "a user-supplied source")
    return (
        f"Use the installed deep-research skill. Run the research task below using the source at "
        f"{source_path} ({kind_note}) as a primary input. Use {slug} as the run slug and keep the "
        f"full audit tree under the matching RESEARCH run directory. Write the final report to "
        f"exactly {deliverable}. User instructions: {instructions.strip()}. Do not ask questions; "
        f"infer missing details and label your assumptions. Complete the report before exiting."
    )


def extract_report_summary(report: str) -> str:
    heading = re.compile(
        r"(?im)^\s*(?:#{1,6}\s*)?(?:\d+(?:\.\d+)*[.)]?\s*)?(bottom line|executive summary)\s*:?\s*$"
    )
    match = heading.search(report)
    if not match:
        return " ".join(report.split())[:900]
    remainder = report[match.end() :]
    end = re.search(r"(?m)^\s*(?:#{1,6}\s+|\d+(?:\.\d+)*[.)]?\s+\S)", remainder)
    section = remainder[: end.start()] if end else remainder
    text = " ".join(section.split())
    return text[:900]


def _terminate_group(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    try:
        os.killpg(proc.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        try:
            proc.terminate()
        except ProcessLookupError:
            return
    deadline = time.monotonic() + 5.0
    while time.monotonic() < deadline:
        if proc.poll() is not None:
            return
        time.sleep(0.05)
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        try:
            proc.kill()
        except ProcessLookupError:
            pass


def minimal_profile_env(profile_home: Path | str | None = None) -> dict[str, str]:
    """Build a scrubbed child environment for the serving Hermes profile."""
    env = {
        name: os.environ[name]
        for name in RUNTIME_ENV_ALLOWLIST
        if name in os.environ and name != "HERMES_HOME"
    }
    if profile_home is not None and str(profile_home):
        env["HERMES_HOME"] = str(profile_home)
    for name in APPROVAL_BYPASS_ENV:
        env.pop(name, None)
    return env


def fallback_child_env() -> dict[str, str]:
    """Isolated-test fallback: inherit the environment without approval-bypass switches."""
    env = dict(os.environ)
    for name in APPROVAL_BYPASS_ENV:
        env.pop(name, None)
    return env


def _approval_denial_hint(tail: str) -> str:
    if not _APPROVAL_DENIAL.search(tail):
        return ""
    return (
        "\n\nThe child may have been stopped by Hermes's approval policy. Analysis and research "
        "run under your normal Hermes approval settings; configure Hermes approvals or the "
        "command/tool allowlist for the installed skills and tools, then retry."
    )


def _spawn(argv: list[str], prompt: str, env: Mapping[str, str] | None = None) -> subprocess.Popen:
    command = [*argv, "chat", "--query-file", "-", "--quiet", "--oneshot", "--max-turns", "200"]
    child_env = dict(env) if env is not None else fallback_child_env()
    if sys.platform.startswith("linux"):
        command = [sys.executable, "-c", _PDEATH_SHIM, *command]
    proc = subprocess.Popen(
        command,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        start_new_session=True,
        env=child_env,
        bufsize=1,
    )
    assert proc.stdin is not None
    try:
        proc.stdin.write(prompt)
        proc.stdin.close()
    except BrokenPipeError:
        pass
    return proc


def run_hermes(
    *,
    command: str,
    prompt: str,
    report_path: Path,
    copy_to: Path | None,
    cancel: threading.Event | None,
    label: str,
    overwrite_copy: bool = False,
    env: Mapping[str, str] | None = None,
) -> HermesResult:
    try:
        argv = resolve_command(command)
    except HermesRunError as exc:
        return HermesResult(False, error=str(exc))
    ensure_private_dir(report_path.parent)
    if copy_to is None:
        return HermesResult(False, error="Missing deliverable copy path")
    if copy_to.exists() and not overwrite_copy:
        return HermesResult(False, error=f"Deliverable already exists: {copy_to}")
    if not copy_to.parent.is_dir():
        return HermesResult(False, error=f"Deliverable folder does not exist: {copy_to.parent}")

    tail: deque[str] = deque(maxlen=30)
    started = time.monotonic()
    _logger.info("Hermes delegate START label=%s command=%s", label, Path(argv[0]).name)
    try:
        proc = _spawn(argv, prompt, env)
    except OSError as exc:
        _logger.error("Hermes delegate ERROR label=%s launch_failed=%s", label, exc)
        return HermesResult(False, error=f"Could not launch Hermes CLI: {exc}")
    _logger.info("Hermes delegate process label=%s pid=%d", label, proc.pid)

    def read_output() -> None:
        assert proc.stdout is not None
        for line in proc.stdout:
            clean = SECRETS.redact(line.rstrip())
            tail.append(clean)
            _logger.info("Hermes %s: %s", label, clean)

    reader = threading.Thread(target=read_output, daemon=True)
    reader.start()
    cancelled = False
    while proc.poll() is None:
        if cancel is not None and cancel.is_set():
            cancelled = True
            _terminate_group(proc)
            break
        time.sleep(0.1)
    try:
        proc.wait(timeout=5)
    except subprocess.TimeoutExpired:
        _terminate_group(proc)
        proc.wait(timeout=5)
    reader.join(timeout=2)
    tail_text = "\n".join(tail)
    elapsed = time.monotonic() - started
    if cancelled:
        _logger.info("Hermes delegate CANCELLED label=%s elapsed=%.2fs", label, elapsed)
        return HermesResult(False, cancelled=True, error="Hermes run cancelled", tail=tail_text)
    if proc.returncode != 0:
        _logger.error("Hermes delegate ERROR label=%s exit=%d elapsed=%.2fs", label, proc.returncode, elapsed)
        return HermesResult(
            False,
            error=(
                f"Hermes exited with status {proc.returncode}. Inspect Hermes session browsing "
                f"for the child run. Output tail:\n{tail_text}{_approval_denial_hint(tail_text)}"
            ),
            tail=tail_text,
        )
    if not report_path.is_file():
        _logger.error("Hermes delegate ERROR label=%s missing_report elapsed=%.2fs", label, elapsed)
        return HermesResult(
            False,
            error=(
                f"Hermes exited successfully but did not write the expected report at {report_path}. "
                f"Inspect Hermes session browsing. Output tail:\n{tail_text}"
            ),
            tail=tail_text,
        )
    try:
        report = report_path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        _logger.error("Hermes delegate ERROR label=%s read_report_failed=%s", label, exc)
        return HermesResult(False, error=f"Cannot read Hermes report: {exc}", tail=tail_text)
    try:
        write_new(copy_to, report if report.endswith("\n") else report + "\n", replace=overwrite_copy)
    except Exception as exc:  # typed output errors all become an actionable failure
        _logger.error("Hermes delegate ERROR label=%s copy_failed=%s", label, exc)
        return HermesResult(False, error=f"Cannot copy Hermes report to {copy_to}: {exc}", tail=tail_text)
    _logger.info(
        "Hermes delegate OK label=%s elapsed=%.2fs chars=%d report=%s copy=%s",
        label, elapsed, len(report), report_path.name, copy_to.name,
    )
    return HermesResult(True, report_path=report_path, output_path=copy_to, summary=extract_report_summary(report), tail=tail_text)


def analysis_paths(slug: str, folder: Path, stem: str) -> tuple[Path, Path, Path]:
    tree = research_dir() / slug
    report = tree / "08_report" / "report.md"
    return tree, report, folder / f"{stem}.analysis.md"


def research_paths(slug: str, folder: Path) -> tuple[Path, Path, Path]:
    tree = research_dir() / slug
    report = tree / "08_report" / "report.md"
    return tree, report, folder / f"{slug}.research.md"
