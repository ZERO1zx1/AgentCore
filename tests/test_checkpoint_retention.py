"""Regression tests: checkpoint retention never exceeds max_manifests."""
import os
import tempfile

from src.checkpoint.manager import CheckpointManager
from src.checkpoint.manifest import TaskManifest


def _ids(d):
    return {f for f in os.listdir(d) if f.endswith("_manifest.json")}


def test_retention_never_exceeds_max_with_protected():
    with tempfile.TemporaryDirectory() as d:
        cm = CheckpointManager(checkpoint_dir=d, max_manifests=3)
        for i in range(10):
            m = TaskManifest(task_id=f"t{i}", input_type="text", sources=[])
            cm.save_checkpoint(m)  # each save protects its own manifest
        files = _ids(d)
        assert len(files) <= 3
        # The most recent task must survive.
        assert "t9_manifest.json" in files


def test_protected_manifest_kept_within_cap():
    """The explicitly protected manifest is always retained, and the total
    kept never exceeds max_manifests (older non-protected ones are pruned)."""
    with tempfile.TemporaryDirectory() as d:
        cm = CheckpointManager(checkpoint_dir=d, max_manifests=3)
        for i in range(3):
            m = TaskManifest(task_id=f"a{i}", input_type="text", sources=[])
            m.save(cm.get_manifest_path(f"a{i}"))
        for i in range(3, 5):
            m = TaskManifest(task_id=f"a{i}", input_type="text", sources=[])
            m.save(cm.get_manifest_path(f"a{i}"))
        # Protect the oldest manifest at prune time.
        old_path = cm.get_manifest_path("a0")
        cm.prune_old_checkpoints(protected_path=old_path)
        files = _ids(d)
        assert len(files) <= 3
        assert "a0_manifest.json" in files  # protected kept


def test_failed_save_preserves_previous_manifest(tmp_path, monkeypatch):
    import pytest

    manager = CheckpointManager(str(tmp_path))
    manifest = TaskManifest(task_id="stable", input_type="text", sources=[])
    manager.save_checkpoint(manifest)
    before = list(tmp_path.iterdir())[0].read_bytes()

    def fail_after_partial_write(data, stream, **kwargs):
        stream.write("{")
        raise OSError("write interrupted")

    monkeypatch.setattr("src.checkpoint.manifest.json.dump", fail_after_partial_write)
    with pytest.raises(OSError, match="write interrupted"):
        manager.save_checkpoint(manifest)
    assert [path.read_bytes() for path in tmp_path.iterdir()] == [before]


def test_corrupt_checkpoint_is_logged(tmp_path, caplog):
    manager = CheckpointManager(str(tmp_path))
    assert manager.load_checkpoint("missing") is None
    assert not caplog.records
    (tmp_path / "bad_manifest.json").write_text("{")
    assert manager.load_checkpoint("bad") is None
    assert "bad_manifest.json" in caplog.text
    assert "JSONDecodeError" in caplog.text


def test_unprotected_prune_keeps_full_capacity(tmp_path):
    manager = CheckpointManager(str(tmp_path), max_manifests=2)
    for task_id in ("a", "b", "c"):
        TaskManifest(task_id, "text", []).save(manager.get_manifest_path(task_id))
    assert len(manager.prune_old_checkpoints()) == 1
    assert len(_ids(tmp_path)) == 2
