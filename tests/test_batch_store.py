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
