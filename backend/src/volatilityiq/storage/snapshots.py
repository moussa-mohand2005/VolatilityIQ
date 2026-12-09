"""Versioned immutable snapshots with an atomically replaced current pointer."""

import json
import os
from pathlib import Path


def current_snapshot(data_root: Path) -> Path:
    """Return the current complete snapshot or raise if none is published."""
    pointer = data_root / "current.json"
    if not pointer.exists():
        raise FileNotFoundError("no published market snapshot")
    snapshot_id = json.loads(pointer.read_text(encoding="utf-8"))["snapshot_id"]
    if not isinstance(snapshot_id, str) or not snapshot_id.isalnum():
        raise ValueError("invalid snapshot pointer")
    snapshot = data_root / "snapshots" / snapshot_id
    if not (snapshot / "manifest.json").exists():
        raise FileNotFoundError("published snapshot is incomplete")
    return snapshot


def publish_pointer(data_root: Path, snapshot_id: str) -> None:
    """Readers see the old or new complete snapshot, never a partial write."""
    temporary = data_root / f"current.{snapshot_id}.tmp"
    temporary.write_text(json.dumps({"snapshot_id": snapshot_id}), encoding="utf-8")
    os.replace(temporary, data_root / "current.json")
