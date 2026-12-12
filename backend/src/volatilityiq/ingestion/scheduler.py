"""One optional scheduler; manual and scheduled writers share the refresh lock."""

import json
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from time import sleep

import duckdb
from filelock import FileLock, Timeout

from volatilityiq.ingestion.pipeline import SYMBOLS, refresh_snapshot
from volatilityiq.ingestion.policy import DataPolicy, policy_provider, read_policy
from volatilityiq.quality.daily import latest_completed_session, scheduled_refresh_slots
from volatilityiq.storage.atomic import replace_file
from volatilityiq.storage.snapshots import current_snapshot

_LOGGER = logging.getLogger(__name__)


def read_scheduler(root: Path) -> dict:
    try:
        return json.loads((root / "scheduler.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save(root: Path, state: dict) -> None:
    root.mkdir(parents=True, exist_ok=True)
    temporary = root / "scheduler.tmp"
    temporary.write_text(json.dumps(state), encoding="utf-8")
    replace_file(temporary, root / "scheduler.json")


def _covers(root: Path, session: str, provider: str) -> bool:
    try:
        snapshot = current_snapshot(root)
        manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
        return (
            manifest["provider"] == provider and manifest["as_of"] >= session
            and all(session not in manifest["missing_sessions"].get(symbol, []) for symbol in SYMBOLS)
        )
    except (OSError, ValueError, KeyError):
        return False


def dispatch_due_refresh(
    root: Path, provider: object, start: str, now: datetime, *, delay_minutes: int = 30,
) -> None:
    try:
        policy = read_policy(root) or DataPolicy(delay_minutes=delay_minutes)
    except (OSError, ValueError) as exc:
        _LOGGER.warning("Data policy unavailable (%s)", type(exc).__name__)
        _save(root, {"heartbeat_at": now.isoformat(), "next_run_at": None, "status": "policy_error"})
        return
    provider = policy_provider(policy, provider)
    due, next_slot = scheduled_refresh_slots(now, policy.delay_minutes)
    session = due.isoformat()
    name = getattr(provider, "name", "unknown_provider")
    previous = read_scheduler(root)
    same_target = previous.get("session") == session and previous.get("provider") == name
    state = {
        "heartbeat_at": now.isoformat(), "next_run_at": next_slot.isoformat(),
        "session": session, "provider": name, "status": "waiting",
        "attempts": previous.get("attempts", 0) if same_target else 0,
        "retry_at": previous.get("retry_at") if same_target else None,
    }
    if not policy.scheduling_enabled:
        state.update(status="disabled", next_run_at=None, retry_at=None)
        _save(root, state)
        return
    if _covers(root, session, name):
        state["retry_at"] = None
        _save(root, state)
        return
    # During the delay after a new close, avoid publishing the new session early.
    if due != latest_completed_session(now) or state["attempts"] >= policy.max_attempts:
        if state["attempts"] >= policy.max_attempts:
            state["status"] = "retry_limit"
        _save(root, state)
        return
    if state["retry_at"] and now < datetime.fromisoformat(state["retry_at"]):
        state["status"] = "retry_wait"
        state["next_run_at"] = state["retry_at"]
        _save(root, state)
        return
    state["status"] = "running"
    _save(root, state)
    try:
        refresh_snapshot(root, provider, start, now, trigger="scheduled")
    except Timeout:
        state["status"] = "writer_busy"
    except (OSError, ValueError, TypeError, KeyError, duckdb.Error) as exc:
        _LOGGER.warning("Scheduled refresh failed (%s)", type(exc).__name__)
        state["status"] = "failed"
    else:
        state["status"] = "waiting" if _covers(root, session, name) else "incomplete"
    if state["status"] not in ("waiting", "writer_busy"):
        state["attempts"] += 1
        if state["attempts"] < policy.max_attempts:
            state["retry_at"] = (now + timedelta(minutes=policy.retry_minutes)).isoformat()
            state["next_run_at"] = state["retry_at"]
        else:
            state["retry_at"] = None
            state["status"] = "retry_limit"
    else:
        state["retry_at"] = None
    _save(root, state)


def run_scheduler(root: Path, provider: object, start: str, *, delay_minutes: int) -> None:
    root.mkdir(parents=True, exist_ok=True)
    with FileLock(str(root / ".scheduler.lock"), timeout=0):
        while True:
            dispatch_due_refresh(root, provider, start, datetime.now(UTC), delay_minutes=delay_minutes)
            sleep(30)
