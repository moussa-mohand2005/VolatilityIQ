from datetime import UTC, datetime

import pandas as pd
import pytest
from filelock import FileLock, Timeout

from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.storage.snapshots import current_snapshot


def source_frame():
    index = pd.DatetimeIndex(["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"])
    return pd.DataFrame({
        "Open": [100, 101, 102, 103], "High": [105, 106, 107, 108],
        "Low": [95, 96, 97, 98], "Close": [102, 103, 104, 105],
        "Adj Close": [101, 102, 103, 104], "Volume": [1000] * 4,
    }, index=index)


class StubProvider:
    def __init__(self, failing_symbol=None):
        self.failing_symbol = failing_symbol

    def fetch_raw(self, symbol, start, end):
        if symbol == self.failing_symbol:
            raise TimeoutError("source unavailable")
        return source_frame()


def test_refresh_publishes_complete_snapshot_with_bronze_silver_gold(tmp_path):
    result = refresh_snapshot(
        tmp_path, StubProvider(), start="2026-01-05",
        now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
    )

    snapshot = current_snapshot(tmp_path)
    assert snapshot.name == result.snapshot_id
    assert (snapshot / "bronze" / "ENR.DE.parquet").exists()
    assert (snapshot / "bronze" / "S92.DE.parquet").exists()
    silver = pd.read_parquet(snapshot / "silver.parquet")
    gold = pd.read_parquet(snapshot / "gold.parquet")
    assert len(silver) == 8
    assert len(gold) == 8
    assert set(gold.columns) >= {"symbol", "trading_date", "log_return", "volatility_20"}
    assert (snapshot / "analytics.duckdb").exists()


def test_failed_refresh_keeps_previous_good_snapshot(tmp_path):
    first = refresh_snapshot(
        tmp_path, StubProvider(), start="2026-01-05",
        now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
    )

    with pytest.raises(TimeoutError):
        refresh_snapshot(
            tmp_path, StubProvider(failing_symbol="S92.DE"), start="2026-01-05",
            now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
        )

    assert current_snapshot(tmp_path).name == first.snapshot_id
    assert len(list((tmp_path / "snapshots").iterdir())) == 1


def test_second_writer_is_rejected_while_refresh_lock_is_held(tmp_path):
    tmp_path.mkdir(exist_ok=True)
    lock = FileLock(str(tmp_path / ".refresh.lock"))
    with lock.acquire(timeout=0), pytest.raises(Timeout):
        refresh_snapshot(
            tmp_path, StubProvider(), start="2026-01-05",
            now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
        )
