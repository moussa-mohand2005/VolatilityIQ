"""Operational entry point; refresh runs outside the HTTP service."""

import argparse
import json
import os
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path

import duckdb

from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.ingestion.policy import DataPolicy, policy_provider, read_policy
from volatilityiq.ingestion.scheduler import run_scheduler
from volatilityiq.ingestion.worker import run_worker
from volatilityiq.providers.synthetic import SyntheticProvider
from volatilityiq.providers.yahoo import YahooProvider
from volatilityiq.storage.runs import list_runs
from volatilityiq.storage.snapshots import current_snapshot
from volatilityiq.storage.validation import validate_snapshot


def _manifest(root: Path) -> tuple[Path, dict]:
    snapshot = current_snapshot(root)
    return snapshot, json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))


def main(
    argv: Sequence[str] | None = None,
    provider_factory: Callable[[], object] | None = None,
    now_fn: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    parser = argparse.ArgumentParser(prog="volatilityiq")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("refresh", "scheduler", "worker", "validate", "status", "runs"):
        command = commands.add_parser(name)
        command.add_argument("--data-root", type=Path,
                             default=Path(os.getenv("VOLATILITYIQ_DATA_DIR", "data")))
        if name in ("refresh", "scheduler", "worker"):
            command.add_argument("--start", required=True)
            command.add_argument("--mode", choices=("real", "synthetic"),
                                 default=os.getenv("VOLATILITYIQ_MODE", "real"))
        if name == "refresh":
            command.add_argument("--trigger", choices=("manual", "scheduled", "retry", "backfill"),
                                 default="manual")
        if name == "scheduler":
            command.add_argument("--delay-minutes", type=int, default=30)
    args = parser.parse_args(argv)
    try:
        if args.command in ("refresh", "scheduler", "worker"):
            selected_provider = (provider_factory() if provider_factory else
                                 SyntheticProvider() if args.mode == "synthetic" else YahooProvider())
        if args.command == "worker":
            run_worker(args.data_root, selected_provider, args.start)
            return 0
        if args.command == "scheduler":
            if not 0 <= args.delay_minutes <= 720:
                parser.error("--delay-minutes must be between 0 and 720")
            run_scheduler(args.data_root, selected_provider, args.start, delay_minutes=args.delay_minutes)
            return 0
        if args.command == "refresh":
            selected_provider = policy_provider(read_policy(args.data_root) or DataPolicy(), selected_provider)
            result = refresh_snapshot(
                args.data_root, selected_provider, args.start, now_fn(), trigger=args.trigger,
            )
            payload = {"snapshot_id": result.snapshot_id, "as_of": result.as_of.isoformat(),
                       "row_count": result.row_count,
                       "missing_sessions": {symbol: [d.isoformat() for d in days]
                                            for symbol, days in result.missing_sessions.items()}}
        elif args.command == "validate":
            payload = validate_snapshot(args.data_root)
        elif args.command == "runs":
            payload = [run.model_dump(mode="json") for run in list_runs(args.data_root)[:30]]
        else:
            _, payload = _manifest(args.data_root)
        print(json.dumps(payload))
    except KeyboardInterrupt:
        return 130
    except (OSError, ValueError, KeyError, duckdb.Error) as exc:
        print(json.dumps({"code": "SNAPSHOT_UNAVAILABLE" if isinstance(exc, FileNotFoundError)
                          else "OPERATION_FAILED", "message": str(exc)}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
