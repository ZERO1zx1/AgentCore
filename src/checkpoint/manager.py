"""Checkpoint Manager for Credit-Safe Agent.
Manages atomic unit checkpoints, git status/commits, and manifest persistence.
"""
import os
import logging
from typing import Optional
from src.checkpoint.manifest import TaskManifest
from src.output.artifact_manager import sanitize_filename

logger = logging.getLogger(__name__)


class CheckpointManager:
    def __init__(self, checkpoint_dir: str = ".agentcore/checkpoints", max_manifests: int = 100,
                 private_task_root: Optional[str] = None):
        self.checkpoint_dir = checkpoint_dir
        self.private_task_root = private_task_root
        self.max_manifests = max(1, int(max_manifests))
        if not self.private_task_root:
            os.makedirs(self.checkpoint_dir, exist_ok=True)

    def get_manifest_path(self, task_id: str) -> str:
        if self.private_task_root:
            return os.path.join(
                self.private_task_root, sanitize_filename(task_id), "checkpoints",
                f"{sanitize_filename(task_id)}_manifest.json",
            )
        # Standard layout must also sanitize task_id so a user-supplied value
        # cannot traverse out of the checkpoint directory (e.g. "../../evil").
        safe_id = sanitize_filename(task_id)
        return os.path.join(self.checkpoint_dir, f"{safe_id}_manifest.json")

    def save_checkpoint(self, manifest: TaskManifest) -> str:
        path = self.get_manifest_path(manifest.task_id)
        manifest.save(path)
        self.prune_old_checkpoints(protected_path=path)
        return path

    def prune_old_checkpoints(self, protected_path: Optional[str] = None) -> list[str]:
        """Keep the newest task manifests; a task's active manifest is protected."""
        if self.private_task_root:
            checkpoint_dir = os.path.dirname(protected_path) if protected_path else self.private_task_root
        else:
            checkpoint_dir = self.checkpoint_dir
        with os.scandir(checkpoint_dir) as entries:
            candidates = [entry for entry in entries if entry.name.endswith("_manifest.json")]
        if len(candidates) <= self.max_manifests:
            return []

        protected = os.path.abspath(protected_path) if protected_path else None
        ranked = []
        for entry in candidates:
            try:
                modified = entry.stat().st_mtime_ns
            except FileNotFoundError:
                continue  # Another worker already pruned this manifest.
            ranked.append((os.path.abspath(entry.path) == protected, modified, entry.path))
        ranked.sort(reverse=True)
        removed = []
        for _, _, path in ranked[self.max_manifests:]:
            try:
                os.remove(path)
            except FileNotFoundError:
                continue
            except OSError as error:
                logger.warning("Could not prune checkpoint %s: %s", path, error)
                continue
            removed.append(path)
        return removed

    def load_checkpoint(self, task_id: str) -> Optional[TaskManifest]:
        path = self.get_manifest_path(task_id)
        try:
            return TaskManifest.load(path)
        except FileNotFoundError:
            return None
        except Exception as error:
            logger.warning("Could not load checkpoint %s (%s)", path, type(error).__name__)
            return None

    def checkpoint_unit(self, manifest: TaskManifest, unit_name: str, completed: bool = True):
        if completed:
            manifest.add_completed_work(unit_name)
            manifest.progress["completed_units"] = manifest.progress.get("completed_units", 0) + 1
        self.save_checkpoint(manifest)
