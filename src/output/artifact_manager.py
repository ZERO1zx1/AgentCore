"""Artifact Manager for AgentCore.
Persists real execution results to disk inside the task's .agentcore structure.
Manifest entries always point to REAL files.
"""
import os
import re
import json
import subprocess
from pathlib import Path
from typing import Dict, Any, List, Optional

_NATIVE_PATH = type(Path("."))


def sanitize_filename(name: str) -> str:
    """Sanitize a filename, removing path separators and dangerous characters."""
    name = os.path.basename(name)  # strip any directory components
    name = re.sub(r'[^A-Za-z0-9._-]', "_", name)
    name = name.strip("._")
    return name or "artifact"


class ArtifactManager:
    def __init__(self, base_dir: str = ".agentcore/tasks", private_artifacts: bool = False):
        self.base_dir = base_dir
        self.private_artifacts = private_artifacts

    def _apply_private_acl(self, path: str) -> None:
        """Restrict a task directory to the current Windows identity and SYSTEM.

        Windows administrators can still take ownership; this protects against
        ordinary accounts that inherit access from a shared parent directory.
        """
        if os.name == "posix":
            try:
                os.chmod(path, 0o700)
            except OSError as exc:
                raise RuntimeError(f"Unable to apply private artifact permissions: {exc}") from exc
            return
        if os.name != "nt":
            raise RuntimeError("private_artifacts is supported on Windows, macOS, and Linux only")
        identity = subprocess.run(
            ["whoami"], capture_output=True, text=True, check=True, timeout=10
        ).stdout.strip()
        if not identity:
            raise RuntimeError("Unable to determine the current Windows identity")
        try:
            subprocess.run(
                ["icacls", path, "/inheritance:r", "/grant:r",
                 f"{identity}:(OI)(CI)F", "/grant:r", "SYSTEM:(OI)(CI)F"],
                capture_output=True, text=True, check=True, timeout=15,
            )
        except (OSError, subprocess.CalledProcessError) as exc:
            raise RuntimeError(f"Unable to apply private artifact permissions: {exc}") from exc

    def task_dir(self, task_id: str) -> str:
        safe = sanitize_filename(task_id)
        return os.path.join(self.base_dir, safe)

    def context_dir(self, task_id: str) -> str:
        return os.path.join(self.task_dir(task_id), "context")

    def resolve_context_dir(self, task_id: str) -> str:
        """Create and protect a task's persisted input-context directory."""
        self._ensure_dir(self.task_dir(task_id))
        return self._ensure_dir(self.context_dir(task_id))

    def artifacts_dir(self, task_id: str) -> str:
        return os.path.join(self.task_dir(task_id), "artifacts")

    def checkpoints_dir(self, task_id: str) -> str:
        return os.path.join(self.task_dir(task_id), "checkpoints")

    def _ensure_dir(self, path: str) -> str:
        # Resolve existing symlinks before creating anything. A lexical prefix
        # check alone is insufficient because a task/category directory can be
        # a symlink to a location outside the artifact root.
        base = _NATIVE_PATH(self.base_dir).resolve(strict=False)
        candidate = _NATIVE_PATH(path).resolve(strict=False)
        self._assert_contained(base, candidate)
        candidate.mkdir(parents=True, exist_ok=True)
        # Re-check after mkdir so a pre-existing symlink or concurrent path
        # replacement cannot silently redirect subsequent writes.
        resolved = candidate.resolve(strict=True)
        self._assert_contained(base, resolved)
        if self.private_artifacts:
            self._apply_private_acl(str(resolved))
        return str(resolved)

    @staticmethod
    def _assert_contained(base: Path, candidate: Path) -> None:
        try:
            contained = os.path.commonpath((str(base), str(candidate))) == str(base)
        except ValueError:
            contained = False
        if not contained:
            raise ValueError(f"Refusing to write outside artifact base dir: {candidate}")

    def _resolve_under_task(self, task_id: str, category: str, filename: str) -> str:
        safe_name = sanitize_filename(filename)
        dir_path = self._ensure_dir(os.path.join(self.task_dir(task_id), category))
        target = _NATIVE_PATH(dir_path, safe_name).resolve(strict=False)
        self._assert_contained(_NATIVE_PATH(self.base_dir).resolve(strict=False), target)
        return str(target)

    def write_text(self, task_id: str, filename: str, content: str) -> str:
        path = self._resolve_under_task(task_id, "artifacts", filename)
        with open(path, "w", encoding="utf-8") as f:
            f.write(content)
        return path

    def write_code(self, task_id: str, filename: str, code: str) -> str:
        safe_name = sanitize_filename(filename)
        if not safe_name.endswith(".py"):
            safe_name += ".py"
        return self.write_text(task_id, safe_name, code)

    def write_json(self, task_id: str, filename: str, data: Dict[str, Any]) -> str:
        safe_name = sanitize_filename(filename)
        if not safe_name.endswith(".json"):
            safe_name += ".json"
        path = self._resolve_under_task(task_id, "artifacts", safe_name)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        return path

    def write_context(self, task_id: str, filename: str, content: str) -> str:
        path = self._resolve_under_task(task_id, "context", filename)
        with open(path, "w", encoding="utf-8") as f:
            f.write(content)
        return path

    def resolve_task_dir(self, task_id: str) -> str:
        return self._ensure_dir(self.task_dir(task_id))
