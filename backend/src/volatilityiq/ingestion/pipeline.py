"""Fetch, validate and publish one coherent market snapshot."""

import json
import os
import shutil
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import duckdb
import pandas as pd
from filelock import FileLock

from volatilityiq.analytics.financial import log_returns, rolling_volatility
from volatilityiq.providers.yahoo import normalize_bars
from volatilityiq.quality.daily import expected_sessions, latest_completed_session, validate_bars
from volatilityiq.storage.snapshots import publish_pointer

SYMBOLS = ("ENR.DE", "S92.DE")
WINDOWS = (20, 60, 120)


@dataclass(frozen=True)
class SnapshotResult:
    snapshot_id: str
    as_of: date
    row_count: int
    missing_sessions: dict[str, tuple[date, ...]]


def _gold_for_symbol(bars: pd.DataFrame, sessions: pd.DatetimeIndex) -> pd.DataFrame:
    ordered = bars.sort_values("trading_date")
    prices = pd.Series(
        ordered["adjusted_close"].to_numpy(),
        index=pd.DatetimeIndex(ordered["trading_date"]),
    )
    result = ordered[["symbol", "trading_date"]].reset_index(drop=True).copy()
    observed = pd.DatetimeIndex(result["trading_date"])
    result["log_return"] = log_returns(prices, sessions).reindex(observed).to_numpy()
    for window in WINDOWS:
        result[f"volatility_{window}"] = (
            rolling_volatility(prices, sessions, window).reindex(observed).to_numpy()
        )
    return result


def _refresh_locked(
    data_root: Path, provider: object, start: str, now_utc: datetime
) -> SnapshotResult:
    """Publish only after both instruments and every artifact validate."""
    data_root = Path(data_root)
    start_date = date.fromisoformat(start)
    as_of = latest_completed_session(now_utc)
    if start_date > as_of:
        raise ValueError("start follows latest completed session")
    end = as_of + timedelta(days=1)
    sessions = expected_sessions(start_date, as_of)
    raw_frames = {}
    silver_frames = []
    gold_frames = []
    missing_sessions = {}
    for symbol in SYMBOLS:
        raw = provider.fetch_raw(symbol, start_date, end)
        canonical = normalize_bars(raw, symbol)
        report = validate_bars(canonical, sessions)
        raw_frames[symbol] = raw
        silver_frames.append(canonical)
        gold_frames.append(_gold_for_symbol(canonical, sessions))
        missing_sessions[symbol] = report.missing_sessions
    silver = pd.concat(silver_frames, ignore_index=True)
    gold = pd.concat(gold_frames, ignore_index=True)
    snapshot_id = uuid4().hex
    staging = data_root / ".staging" / snapshot_id
    published = data_root / "snapshots" / snapshot_id
    try:
        (staging / "bronze").mkdir(parents=True)
        for symbol, raw in raw_frames.items():
            raw.to_parquet(staging / "bronze" / f"{symbol}.parquet")
        silver.to_parquet(staging / "silver.parquet", index=False)
        gold.to_parquet(staging / "gold.parquet", index=False)
        with duckdb.connect(str(staging / "analytics.duckdb")) as con:
            con.register("silver_frame", silver)
            con.register("gold_frame", gold)
            con.execute("CREATE TABLE silver_daily_prices AS SELECT * FROM silver_frame")
            con.execute("CREATE TABLE gold_daily_risk AS SELECT * FROM gold_frame")
        manifest = {
            "snapshot_id": snapshot_id, "as_of": as_of.isoformat(),
            "retrieved_at": now_utc.isoformat(), "provider": "yfinance",
            "row_count": len(silver),
            "missing_sessions": {
                symbol: [day.isoformat() for day in dates]
                for symbol, dates in missing_sessions.items()
            },
        }
        (staging / "manifest.json").write_text(
            json.dumps(manifest, indent=2), encoding="utf-8"
        )
        published.parent.mkdir(parents=True, exist_ok=True)
        os.replace(staging, published)
        publish_pointer(data_root, snapshot_id)
    finally:
        if staging.exists():
            shutil.rmtree(staging)
    return SnapshotResult(snapshot_id, as_of, len(silver), missing_sessions)


def refresh_snapshot(
    data_root: Path, provider: object, start: str, now_utc: datetime
) -> SnapshotResult:
    """Allow one refresh writer at a time, across processes."""
    data_root = Path(data_root)
    data_root.mkdir(parents=True, exist_ok=True)
    with FileLock(str(data_root / ".refresh.lock"), timeout=0):
        return _refresh_locked(data_root, provider, start, now_utc)
