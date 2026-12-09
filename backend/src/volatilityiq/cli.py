"""Operational entry point; refresh runs outside the HTTP service."""

import argparse
import json
import os
from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path

import duckdb
import pandas as pd

from volatilityiq.ingestion.pipeline import SYMBOLS, refresh_snapshot
from volatilityiq.providers.yahoo import YahooProvider
from volatilityiq.quality.daily import expected_sessions, validate_bars
from volatilityiq.storage.snapshots import current_snapshot


def _manifest(root: Path) -> tuple[Path, dict]:
    snapshot = current_snapshot(root)
    return snapshot, json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))


def _validate(root: Path) -> dict:
    snapshot, manifest = _manifest(root)
    silver = pd.read_parquet(snapshot / "silver.parquet")
    gold = pd.read_parquet(snapshot / "gold.parquet")
    if len(silver) != manifest["row_count"] or len(gold) != len(silver):
        raise ValueError("snapshot row counts disagree")
    for symbol in SYMBOLS:
        rows = silver.loc[silver["symbol"] == symbol]
        if rows.empty:
            raise ValueError(f"snapshot missing {symbol}")
        sessions = expected_sessions(rows["trading_date"].min(), rows["trading_date"].max())
        validate_bars(rows, sessions)
    with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
        price_count = con.execute("SELECT COUNT(*) FROM silver_daily_prices").fetchone()[0]
        risk_count = con.execute("SELECT COUNT(*) FROM gold_daily_risk").fetchone()[0]
    if price_count != len(silver) or risk_count != len(gold):
        raise ValueError("DuckDB and Parquet row counts disagree")
    return {"snapshot_id": manifest["snapshot_id"], "row_count": len(silver), "valid": True}


def main(
    argv: Sequence[str] | None = None,
    provider_factory: Callable[[], object] = YahooProvider,
    now_fn: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> int:
    parser = argparse.ArgumentParser(prog="volatilityiq")
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("refresh", "validate", "status"):
        command = commands.add_parser(name)
        command.add_argument("--data-root", type=Path,
                             default=Path(os.getenv("VOLATILITYIQ_DATA_DIR", "data")))
        if name == "refresh":
            command.add_argument("--start", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "refresh":
            result = refresh_snapshot(args.data_root, provider_factory(), args.start, now_fn())
            payload = {"snapshot_id": result.snapshot_id, "as_of": result.as_of.isoformat(),
                       "row_count": result.row_count,
                       "missing_sessions": {symbol: [d.isoformat() for d in days]
                                            for symbol, days in result.missing_sessions.items()}}
        elif args.command == "validate":
            payload = _validate(args.data_root)
        else:
            _, payload = _manifest(args.data_root)
        print(json.dumps(payload))
    except (OSError, ValueError, KeyError, duckdb.Error) as exc:
        print(json.dumps({"code": "SNAPSHOT_UNAVAILABLE" if isinstance(exc, FileNotFoundError)
                          else "OPERATION_FAILED", "message": str(exc)}))
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
