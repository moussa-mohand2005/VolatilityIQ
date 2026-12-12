"""Versioned immutable snapshots with an atomically replaced current pointer."""

import json
import logging
import shutil
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from volatilityiq.quality.daily import latest_completed_session
from volatilityiq.storage.atomic import replace_file

_LOGGER = logging.getLogger(__name__)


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
    replace_file(temporary, data_root / "current.json")


def same_day_vintages(
    data_root: Path, symbol: str, provider: str, end: date,
) -> dict[date, tuple[Path, datetime]]:
    """Select the first available complete vintage for each Xetra session."""
    exchange = ZoneInfo("Europe/Berlin")
    selected: dict[date, tuple[datetime, datetime, Path]] = {}
    for path in (data_root / "snapshots").glob("*/manifest.json"):
        try:
            manifest = json.loads(path.read_text(encoding="utf-8"))
            if manifest["provider"] != provider or manifest["snapshot_id"] != path.parent.name:
                continue
            day = date.fromisoformat(manifest["as_of"])
            if day > end:
                continue
            if "latest_observations" in manifest:
                observed = manifest["latest_observations"].get(symbol) == day.isoformat()
            else:
                missing = manifest["missing_sessions"].get(symbol)
                observed = missing is not None and day.isoformat() not in missing
            if not observed:
                continue
            collected = datetime.fromisoformat(
                manifest.get("instrument_retrieved_at", {}).get(symbol, manifest["retrieved_at"]),
            )
            built = datetime.fromisoformat(manifest.get("built_at", manifest["retrieved_at"]))
            if not collected.tzinfo or not built.tzinfo:
                continue
            if collected.astimezone(exchange).date() != day or built.astimezone(exchange).date() != day:
                continue
            if built < collected or latest_completed_session(collected) != day:
                continue
        except (OSError, TypeError, ValueError, KeyError, AttributeError):
            continue
        candidate = (built, collected, path.parent)
        if (path.parent / "analytics.duckdb").is_file() and (day not in selected or candidate < selected[day]):
            selected[day] = candidate
    return {day: (path, collected) for day, (_, collected, path) in selected.items()}
from volatilityiq.instruments import EQUITIES


def expire_redundant_snapshots(
    data_root: Path, previous: Path | None, now: datetime, retention_days: int,
) -> int:
    """Remove expired snapshots while the caller holds the refresh lock."""
    live = current_snapshot(data_root)
    protected = {live, previous}
    store = live.parent.resolve()
    candidates = []
    latest_by_provider: dict[str, tuple[datetime, Path]] = {}
    for path in live.parent.glob("*/manifest.json"):
        snapshot = path.parent
        if not snapshot.name.isalnum() or snapshot.resolve() != store / snapshot.name:
            continue
        try:
            manifest = json.loads(path.read_text(encoding="utf-8"))
            built = datetime.fromisoformat(manifest.get("built_at", manifest["retrieved_at"]))
            provider = manifest["provider"]
            if not built.tzinfo or manifest["snapshot_id"] != snapshot.name:
                continue
            candidate = (built, snapshot)
            if provider not in latest_by_provider or candidate > latest_by_provider[provider]:
                latest_by_provider[provider] = candidate
        except (OSError, TypeError, ValueError, KeyError):
            continue
        if built <= now - timedelta(days=retention_days):
            candidates.append(snapshot)
    if not candidates:
        return 0
    protected.update(path for _, path in latest_by_provider.values())
    for provider in latest_by_provider:
        for symbol in EQUITIES:
            vintages = same_day_vintages(data_root, symbol, provider, now.date())
            protected.update(path for path, _ in vintages.values())
    expired = 0
    for snapshot in candidates:
        if snapshot in protected:
            continue
        try:
            shutil.rmtree(snapshot)
        except OSError as exc:
            _LOGGER.warning("Snapshot retention failed for %s (%s)", snapshot.name, type(exc).__name__)
        else:
            expired += 1
    return expired
