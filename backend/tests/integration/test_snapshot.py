from datetime import UTC, datetime

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from filelock import FileLock, Timeout

from volatilityiq.api.app import create_app
from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.providers.synthetic import SyntheticProvider
from volatilityiq.quality.daily import DataQualityError
from volatilityiq.storage.runs import RunJournal, read_run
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


def test_pipeline_performance_reports_measured_attempts_and_real_run_outcomes(tmp_path):
    now = datetime(2026, 1, 8, 18, tzinfo=UTC)
    refresh_snapshot(tmp_path, StubProvider(), "2026-01-05", now)
    with pytest.raises(TimeoutError):
        refresh_snapshot(tmp_path, StubProvider("S92.DE"), "2026-01-05", now)

    response = TestClient(create_app(tmp_path)).get("/api/v1/data/performance")
    assert response.status_code == 200
    result = response.json()
    assert (result["successful"], result["failed"], result["success_rate"]) == (1, 1, 0.5)
    assert [run["processed_records"] for run in result["runs"]] == [8, 4]
    assert all(run["duration_ms"] >= 0 for run in result["runs"])
    source, = result["sources"]
    assert (source["attempts"], source["failed"], source["timing_samples"]) == (6, 3, 6)
    assert source["median_ms"] >= 0

    client = TestClient(create_app(tmp_path))
    failed, = client.get("/api/v1/data/runs", params={"limit": 1, "status": "failed"}).json()
    previous, = client.get("/api/v1/data/runs", params={"limit": 1, "before": failed["run_id"]}).json()
    assert previous["status"] == "success" and previous["run_id"] != failed["run_id"]
    assert client.get("/api/v1/data/runs", params={"before": previous["run_id"]}).json() == []
    assert client.get("/api/v1/data/runs", params={"before": "invalid"}).status_code == 422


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


def test_run_history_exposes_retry_and_failure_without_leaking_provider_messages(tmp_path):
    class IntermittentSource(StubProvider):
        def __init__(self):
            super().__init__()
            self.attempts = 0

        def fetch_raw(self, symbol, start, end):
            if symbol == "ENR.DE" and self.attempts == 0:
                self.attempts += 1
                raise TimeoutError("internal-source-detail")
            return super().fetch_raw(symbol, start, end)

    cutoff = datetime(2026, 1, 9, 18, tzinfo=UTC)
    snapshot = refresh_snapshot(tmp_path, IntermittentSource(), "2026-01-05", cutoff)
    with pytest.raises(TimeoutError):
        refresh_snapshot(tmp_path, StubProvider("S92.DE"), "2026-01-05", cutoff)
    client = TestClient(create_app(tmp_path))
    response = client.get("/api/v1/data/runs")
    assert response.status_code == 200
    runs = response.json()
    assert [run["status"] for run in runs] == ["failed", "success"]
    assert runs[1]["snapshot_id"] == snapshot.snapshot_id
    assert runs[1]["records"] == 8
    good = client.get(f'/api/v1/data/runs/{runs[1]["run_id"]}').json()
    assert any(event["code"] == "EXTRACTION_RETRY" for event in good["events"])
    assert any(step["stage"] == "publication" and step["status"] == "success"
               for step in good["stages"])
    bad = client.get(f'/api/v1/data/runs/{runs[0]["run_id"]}')
    assert bad.status_code == 200
    assert "source unavailable" not in bad.text
    assert "internal-source-detail" not in str(good)
    assert bad.json()["stages"][-1]["symbol"] == "S92.DE"
    assert current_snapshot(tmp_path).name == snapshot.snapshot_id


def test_next_writer_reconciles_an_abandoned_journal(tmp_path):
    stale = RunJournal(tmp_path, "fixture", "2026-01-05", "scheduled")
    refresh_snapshot(
        tmp_path, StubProvider(), "2026-01-05", datetime(2026, 1, 9, 18, tzinfo=UTC),
    )
    record = read_run(tmp_path, stale.record.run_id)
    assert record.status == "interrupted"
    assert record.ended_at is None  # A killed writer's actual stop time is unknown.
    assert record.events[-1].code == "WRITER_INTERRUPTED"


def test_api_distinguishes_expected_and_last_observed_sessions(tmp_path):
    refresh_snapshot(
        tmp_path, StubProvider(), "2026-01-05", datetime(2026, 1, 9, 18, tzinfo=UTC),
    )
    client = TestClient(create_app(tmp_path))
    status = client.get("/api/v1/data/status").json()
    assert status["as_of"] == "2026-01-09"
    assert status["latest_observations"]["ENR.DE"] == "2026-01-08"
    metadata = client.get("/api/v1/analytics/ENR.DE").json()["metadata"]
    assert metadata["last_price_date"] == "2026-01-08"
    (current_snapshot(tmp_path) / "analytics.duckdb").unlink()
    assert client.get("/health/ready").status_code == 503
    assert client.get("/api/v1/data/runs").json()[0]["status"] == "success"


def test_quality_rejection_is_quarantined_and_reported_without_source_values(tmp_path):
    class InvalidSource(StubProvider):
        def fetch_raw(self, symbol, start, end):
            frame = super().fetch_raw(symbol, start, end)
            if symbol == "S92.DE":
                frame.iloc[1, frame.columns.get_loc("Volume")] = -987654321
                frame.iloc[1, frame.columns.get_loc("Adj Close")] = -1
            return frame

    cutoff = datetime(2026, 1, 9, 18, tzinfo=UTC)
    snapshot = refresh_snapshot(tmp_path, StubProvider(), "2026-01-05", cutoff)
    with pytest.raises(DataQualityError):
        refresh_snapshot(tmp_path, InvalidSource(), "2026-01-05", cutoff)

    client = TestClient(create_app(tmp_path))
    history = client.get("/api/v1/data/quality?symbol=S92.DE")
    assert history.status_code == 200
    rejected, passed = history.json()
    observation = rejected["observation"]
    assert observation["rows_rejected"] == 1 and observation["quarantined"]
    assert {rule["column"] for rule in observation["checks"]} == {"volume", "adjusted_close"}
    assert "987654321" not in history.text
    assert passed["observation"]["expected_sessions"] == 5
    assert passed["observation"]["observed_sessions"] == 4
    archived = tmp_path / "quarantine" / rejected["run_id"]
    assert len(pd.read_parquet(archived / "S92.DE.source.parquet")) == 4
    assert pd.read_parquet(archived / "S92.DE.rejected.parquet")["volume"].tolist() == [-987654321]
    assert current_snapshot(tmp_path).name == snapshot.snapshot_id


def test_second_writer_is_rejected_while_refresh_lock_is_held(tmp_path):
    tmp_path.mkdir(exist_ok=True)
    lock = FileLock(str(tmp_path / ".refresh.lock"))
    with lock.acquire(timeout=0), pytest.raises(Timeout):
        refresh_snapshot(
            tmp_path, StubProvider(), start="2026-01-05",
            now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
        )


def test_synthetic_snapshot_cannot_be_mistaken_for_market_data(tmp_path):
    refresh_snapshot(
        tmp_path, SyntheticProvider(), start="2024-01-02",
        now_utc=datetime(2026, 1, 9, 18, tzinfo=UTC),
    )

    manifest = (current_snapshot(tmp_path) / "manifest.json").read_text(encoding="utf-8")
    assert '"provider": "synthetic_fixture"' in manifest
    assert '"adjustment_method": "none (synthetic prices)"' in manifest
