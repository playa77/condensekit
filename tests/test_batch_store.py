import json
import threading

from condensekit_plugin.batch_store import BatchStore


def _entry(instructions):
    return {
        "operation": "summarize",
        "sources": [{"kind": "file", "path": "/tmp/source.txt"}],
        "targets": ["5x"],
        "instructions": instructions,
    }


def test_batch_store_concurrent_add_update_snapshot(tmp_path):
    store = BatchStore(tmp_path / "batches")
    base_ids = [store.add(_entry(f"base-{i}"))[0]["id"] for i in range(8)]
    errors = []
    stop = threading.Event()
    snapshots = []

    def updater(entry_id, index):
        try:
            store.update(entry_id, {"instructions": f"updated-{index}"})
        except Exception as exc:  # pragma: no cover - surfaced by assertion below
            errors.append(exc)

    def adder(index):
        try:
            store.add(_entry(f"added-{index}"))
        except Exception as exc:  # pragma: no cover - surfaced by assertion below
            errors.append(exc)

    def snapshotter():
        try:
            while not stop.is_set():
                snapshots.append(store.snapshot())
                # Polling at full speed under the GIL can starve the writer threads.
                stop.wait(0.001)
        except Exception as exc:  # pragma: no cover - surfaced by assertion below
            errors.append(exc)

    snapshot_threads = [threading.Thread(target=snapshotter) for _ in range(3)]
    workers = []
    for index, entry_id in enumerate(base_ids):
        workers.append(threading.Thread(target=updater, args=(entry_id, index)))
        workers.append(threading.Thread(target=adder, args=(index,)))
    for thread in snapshot_threads + workers:
        thread.start()
    for thread in workers:
        thread.join(timeout=5)
    stop.set()
    for thread in snapshot_threads:
        thread.join(timeout=5)
    assert not errors
    assert all(not thread.is_alive() for thread in snapshot_threads + workers)
    assert snapshots
    final = store.snapshot()
    assert final["revision"] == 24
    assert len(final["entries"]) == 16
    by_id = {entry["id"]: entry for entry in final["entries"]}
    for index, entry_id in enumerate(base_ids):
        assert by_id[entry_id]["instructions"] == f"updated-{index}"
    added = [entry for entry in final["entries"] if entry["instructions"].startswith("added-")]
    assert len(added) == 8
    persisted = json.loads((tmp_path / "batches" / "current.json").read_text())
    assert persisted == final


def test_startup_drops_retired_source_tasks_and_leaves_others_unchanged(tmp_path, caplog):
    import logging

    root = tmp_path / "batches"
    root.mkdir()
    kept_one = {
        "id": "e_keep1",
        "operation": "summarize",
        "sources": [{"kind": "file", "path": "/tmp/a.txt"}],
        "targets": ["10x"],
        "analyze": False,
        "language": "auto",
        "instructions": "",
        "destination": None,
        "created_at": "2026-12-30T10:00:00+0000",
    }
    retired = {
        "id": "e_old1",
        "operation": "summarize",
        "sources": [{"kind": "workdoc", "doc_id": "wd_old", "revision": "rv_1"}],
        "targets": ["10x"],
        "analyze": False,
        "language": "auto",
        "instructions": "",
        "destination": "/tmp/out",
        "created_at": "2026-12-29T10:00:00+0000",
    }
    retired_mixed = {
        "id": "e_old2",
        "operation": "translate",
        "sources": [
            {"kind": "url", "url": "https://example.test/a"},
            {"kind": "workdoc", "doc_id": "wd_other"},
        ],
        "targets": [],
        "analyze": False,
        "language": "en",
        "instructions": "",
        "destination": "/tmp/out",
        "created_at": "2026-12-29T11:00:00+0000",
    }
    kept_two = {
        "id": "e_keep2",
        "operation": "research",
        "sources": [{"kind": "folder", "path": "/tmp/docs"}],
        "targets": [],
        "analyze": False,
        "language": "auto",
        "instructions": "investigate",
        "destination": "/tmp/out",
        "created_at": "2026-12-30T11:00:00+0000",
    }
    current = {"revision": 7, "entries": [kept_one, retired, kept_two, retired_mixed]}
    (root / "current.json").write_text(json.dumps(current))
    with caplog.at_level(logging.WARNING, logger="condensekit"):
        store = BatchStore(root)
    snapshot = store.snapshot()
    assert snapshot["entries"] == [kept_one, kept_two]
    assert snapshot["revision"] == 8
    persisted = json.loads((root / "current.json").read_text())
    assert persisted == snapshot
    assert any("2" in record.getMessage() for record in caplog.records)


def test_startup_does_not_rewrite_clean_batch_file(tmp_path):
    root = tmp_path / "batches"
    root.mkdir()
    clean = {"revision": 3, "entries": [_entry("keep")]}
    path = root / "current.json"
    path.write_text(json.dumps(clean))
    before = path.read_bytes()
    store = BatchStore(root)
    assert store.snapshot() == clean
    assert path.read_bytes() == before
