"""Execute authenticated operator jobs outside the HTTP process."""

import json
from datetime import UTC, datetime
from pathlib import Path
from time import sleep

import duckdb
from filelock import FileLock, Timeout

from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.ingestion.policy import DataPolicy, policy_provider, read_policy
from volatilityiq.storage.jobs import claim, defer, finish, recover_unfinished
from volatilityiq.storage.runs import list_runs
from volatilityiq.storage.snapshots import current_snapshot
from volatilityiq.storage.validation import validate_snapshot


def process_next_job(root: Path, provider: object, start: str, now: datetime) -> bool:
    job = claim(root)
    if job is None:
        return False
    action = job.request.action
    triggers = {"refresh_instrument": "instrument", "backfill": "backfill", "rebuild": "rebuild"}
    try:
        if action == "validate":
            result = validate_snapshot(root)
        else:
            provider = policy_provider(read_policy(root) or DataPolicy(), provider)
            request_start = job.request.start_date.isoformat() if job.request.start_date else start
            refresh = refresh_snapshot(
                root, provider, request_start, now,
                trigger="retry" if job.retry_of else triggers.get(action, "manual"),
                target_symbol=job.request.symbol, rebuild=action == "rebuild", job_id=job.id,
            )
            result = {"snapshot_id": refresh.snapshot_id, "row_count": refresh.row_count,
                      "as_of": refresh.as_of.isoformat()}
    except Timeout:
        defer(root, job.id)
        return False
    except (OSError, ValueError, KeyError, TypeError, duckdb.Error) as exc:
        finish(root, job.id, error_code=type(exc).__name__)
    else:
        finish(root, job.id, result=result)
    return True


def _recover_completed_jobs(root: Path) -> None:
    for run in list_runs(root):
        if run.job_id and run.status == "success":
            finish(root, run.job_id, result={"snapshot_id": run.snapshot_id, "row_count": run.records})
    try:
        snapshot = current_snapshot(root)
        manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
        if manifest.get("job_id"):
            finish(root, manifest["job_id"], result={"snapshot_id": snapshot.name,
                   "row_count": manifest["row_count"], "as_of": manifest["as_of"]})
    except (OSError, ValueError, KeyError):
        pass  # A fresh installation may not have any published snapshot yet.


def run_worker(root: Path, provider: object, start: str) -> None:
    root.mkdir(parents=True, exist_ok=True)
    with FileLock(str(root / ".operator.lock"), timeout=0):
        _recover_completed_jobs(root)
        recover_unfinished(root)
        while True:
            if not process_next_job(root, provider, start, datetime.now(UTC)):
                sleep(2)
