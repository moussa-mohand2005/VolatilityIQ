"""Revalidate the published snapshot without changing its pointer."""

import json
from pathlib import Path

import duckdb
import pandas as pd

from volatilityiq.instruments import EQUITIES
from volatilityiq.quality.daily import expected_sessions, validate_bars
from volatilityiq.storage.snapshots import current_snapshot


def validate_snapshot(root: Path) -> dict:
    snapshot = current_snapshot(root)
    manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
    silver = pd.read_parquet(snapshot / "silver.parquet")
    gold = pd.read_parquet(snapshot / "gold.parquet")
    if len(silver) != manifest["row_count"] or len(gold) != len(silver):
        raise ValueError("snapshot row counts disagree")
    for symbol in (*EQUITIES, *manifest.get("benchmarks", [])):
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

