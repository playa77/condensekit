import stat
from datetime import date

import pytest

from condensekit_plugin.errors import OutputExists
from condensekit_plugin.naming import (
    allocate_research_slug,
    is_generated_output,
    is_source_name,
    kebab_slug,
    next_daily_sequence,
    sanitize_title,
)
from condensekit_plugin.output import allocate_daily_write, write_new


def test_names_exclusion_and_sanitization():
    assert is_source_name("a.md") and is_source_name("a.PDF") and not is_source_name("a.json")
    for name in ["a.5x.md", "a.10x.md", "a.20x.md", "a.350w.md", "a.analysis.md", "a.research.md", "a.en.md", "a.proofread.md", "2026-01-01-001.md", "2026-01-01-1000.txt"]:
        assert is_generated_output(name), name
        assert not is_source_name(name), name
    assert not is_generated_output("a.source.md")
    assert sanitize_title("  a/b? c  ", "fallback") == "a b c"
    assert sanitize_title("...", "host.example") == "host.example"
    assert kebab_slug("Four score and seven years ago today now", max_words=6) == "four-score-and-seven-years-ago"
    slug, tree, copy = allocate_research_slug("topic", __import__("pathlib").Path("/tmp/research-x"), __import__("pathlib").Path("/tmp/out-x"))
    assert slug == "topic" and tree.name == "topic" and copy.name == "topic.research.md"


def test_daily_sequence_scans_highest_and_expands_beyond_999(tmp_path):
    (tmp_path / "2026-12-29-003.md").write_text("x")
    (tmp_path / "2026-12-29-1000.md").write_text("x")
    (tmp_path / "2026-12-29-999.txt").write_text("x")
    name, _ = next_daily_sequence(tmp_path, "md", date(2026, 12, 29))
    assert name == "2026-12-29-1001.md"
    name, _ = next_daily_sequence(tmp_path, "txt", date(2026, 12, 29))
    assert name == "2026-12-29-1000.txt"
    # Allocation uses the current local date at write time; seed that date rather
    # than assuming the test suite runs on a fixed day.
    allocate_dir = tmp_path / "allocate"
    allocate_dir.mkdir()
    today = date.today().isoformat()
    (allocate_dir / f"{today}-001.md").write_text("existing")
    path = allocate_daily_write(allocate_dir, "md", "new\n")
    assert path.name == f"{today}-002.md"
    assert path.read_text() == "new\n"


def test_write_new_is_private_atomic_and_never_overwrites(tmp_path):
    target = tmp_path / "out.md"
    write_new(target, "first")
    assert target.read_text() == "first"
    assert stat.S_IMODE(target.stat().st_mode) == 0o600
    with pytest.raises(OutputExists):
        write_new(target, "second")
    assert target.read_text() == "first"
    assert not [p for p in tmp_path.iterdir() if p.name.startswith(".condensekit-")]
    # Explicit replacement is reserved for private state files.
    write_new(target, "replaced", replace=True)
    assert target.read_text() == "replaced"
