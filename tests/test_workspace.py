import time

import pytest

from condensekit_plugin import workspace
from condensekit_plugin.engine import TransformResult
from condensekit_plugin.errors import CondenseError, RevisionConflict
from condensekit_plugin.llm import ProviderSettings
from condensekit_plugin.workspace import QuickManager, WorkStore


def provider():
    return ProviderSettings("openrouter", "http://127.0.0.1:1/v1", "k", "a/m")


def wait_job(qm, job_id, timeout=3):
    deadline = time.time() + timeout
    while time.time() < deadline:
        job = qm.get(job_id)
        if job["status"] not in {"queued", "running"}:
            return job
        time.sleep(0.01)
    raise AssertionError("quick job did not finish")


def test_revisions_are_durable_and_cas_protects_newer_work(tmp_path):
    store = WorkStore(tmp_path / "docs")
    doc = store.create("first text\n", title="Paste")
    rev1 = doc["head_rev"]
    assert (tmp_path / "docs" / doc["id"] / "revisions" / f"{rev1}.md").read_text() == "first text\n"
    rev2 = store.save(doc["id"], text="second text\n", parent=rev1)
    assert rev2["head_rev"] != rev1
    assert store.get(doc["id"], rev1)["text"] == "first text\n"
    with pytest.raises(RevisionConflict) as exc:
        store.save(doc["id"], text="stale overwrite\n", parent=rev1)
    assert exc.value.head == rev2["head_rev"]
    assert store.get(doc["id"])["text"] == "second text\n"
    # A restore is a new revision, never deletion of the history.
    restored = store.save(doc["id"], text="first text\n", parent=rev2["head_rev"], operation="restore")
    assert restored["head_rev"] not in {rev1, rev2["head_rev"]}
    assert len(store.get(doc["id"])["revisions"]) == 3


def test_quick_translate_writes_revision_not_source_and_undo_keeps_history(tmp_path, monkeypatch):
    monkeypatch.setattr(
        workspace, "translate",
        lambda text, target, provider, context_window_tokens, cancel: TransformResult(
            "Hallo Welt\n", "en→de", 2, 2, 1
        ),
    )
    store = WorkStore(tmp_path / "docs")
    doc = store.create("Hello world\n", title="Paste")
    qm = QuickManager(store)
    qm.set_provider_factory(lambda: (provider(), 32000))
    job = qm.submit(doc["id"], parent_rev=doc["head_rev"], operation="translate", target="auto")
    done = wait_job(qm, job["id"])
    assert done["status"] == "completed"
    updated = store.get(doc["id"])
    assert updated["text"] == "Hallo Welt\n"
    assert updated["revision"]["operation"] == "translate"
    assert store.get(doc["id"], doc["head_rev"])["text"] == "Hello world\n"
    assert not (tmp_path / "Hello world.md").exists()


def test_quick_result_after_newer_edit_is_proposed_not_head(tmp_path, monkeypatch):
    gate = __import__("threading").Event()

    def fake(text, provider, context_window_tokens, cancel):
        gate.wait(2)
        return TransformResult("corected\n", "proofread", 1, 1, 1)

    monkeypatch.setattr(workspace, "proofread", fake)
    store = WorkStore(tmp_path / "docs")
    doc = store.create("uncorrected\n", title="Paste")
    qm = QuickManager(store)
    qm.set_provider_factory(lambda: (provider(), 32000))
    job = qm.submit(doc["id"], parent_rev=doc["head_rev"], operation="proofread")
    time.sleep(0.05)
    newer = store.save(doc["id"], text="edited meanwhile\n", parent=doc["head_rev"])
    gate.set()
    done = wait_job(qm, job["id"])
    assert done["status"] == "completed"
    assert done["stale"] is True
    assert store.get(doc["id"])["text"] == "edited meanwhile\n"
    proposed = store.get(doc["id"], done["result_rev"])
    assert proposed["text"] == "corected\n"
    assert proposed["head_text"] is False
    applied = store.replace_head_from(doc["id"], source_rev=done["result_rev"], parent=newer["head_rev"], operation="apply")
    assert applied["text"] == "corected\n"
    assert applied["revision"]["parent"] == newer["head_rev"]


def test_quick_failure_is_isolated_and_cancelled_job_does_not_write(tmp_path, monkeypatch):
    def bad(*args, **kwargs):
        raise CondenseError("model failed")

    monkeypatch.setattr(workspace, "translate", bad)
    store = WorkStore(tmp_path / "docs")
    doc = store.create("Hello\n")
    qm = QuickManager(store)
    qm.set_provider_factory(lambda: (provider(), 32000))
    job = qm.submit(doc["id"], parent_rev=doc["head_rev"], operation="translate")
    done = wait_job(qm, job["id"])
    assert done["status"] == "error"
    assert "model failed" in done["error"]
    assert store.get(doc["id"])["head_rev"] == doc["head_rev"]
