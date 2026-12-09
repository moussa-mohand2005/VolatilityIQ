from datetime import UTC, date, datetime

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from volatilityiq.api.app import create_app
from volatilityiq.ingestion.pipeline import refresh_snapshot
from volatilityiq.quality.daily import expected_sessions


class SyntheticProvider:
    def fetch_raw(self, symbol, start, end):
        sessions = expected_sessions(start, date(2026, 12, 8))
        increments = 0.001 + 0.012 * np.sin(np.arange(len(sessions)) / 7)
        price = 100 * np.exp(np.cumsum(increments))
        return pd.DataFrame({
            "Open": price, "High": price * 1.01, "Low": price * 0.99,
            "Close": price, "Adj Close": price, "Volume": np.full(len(sessions), 1000),
        }, index=sessions)


def client_with_snapshot(tmp_path):
    refresh_snapshot(
        tmp_path, SyntheticProvider(), start="2024-01-02",
        now_utc=datetime(2026, 12, 9, 12, tzinfo=UTC),
    )
    return TestClient(create_app(tmp_path))


def test_readiness_and_analytics_report_missing_snapshot(tmp_path):
    client = TestClient(create_app(tmp_path))

    assert client.get("/health/live").status_code == 200
    assert client.get("/health/ready").status_code == 503
    response = client.get("/api/v1/analytics/ENR.DE")
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "SNAPSHOT_UNAVAILABLE"


def test_analytics_answers_both_questions_with_explicit_units(tmp_path):
    client = client_with_snapshot(tmp_path)

    response = client.get("/api/v1/analytics/ENR.DE?window=20&start=2026-01-01")

    assert response.status_code == 200
    result = response.json()
    assert result["metadata"]["window_sessions"] == 20
    assert result["metadata"]["annualization_factor"] == 252
    assert result["metadata"]["volatility_unit"] == "decimal_fraction"
    assert result["metadata"]["reference_count"] >= 252
    assert result["summary"]["current"] is not None
    assert 0 <= result["summary"]["percentile"] <= 100
    assert len(result["volatility_series"]) > 0
    assert len(result["reference_distribution"]) >= 252
    assert all(row["date"] >= "2026-01-01" for row in result["price_series"])


def test_chart_zoom_does_not_change_historical_reference(tmp_path):
    client = client_with_snapshot(tmp_path)

    full = client.get("/api/v1/analytics/S92.DE?window=20&start=2025-01-01").json()
    zoom = client.get("/api/v1/analytics/S92.DE?window=20&start=2026-07-01").json()

    assert full["summary"] == zoom["summary"]
    assert full["metadata"]["reference_count"] == zoom["metadata"]["reference_count"]
    assert len(full["volatility_series"]) > len(zoom["volatility_series"])


def test_bad_symbol_and_window_are_rejected(tmp_path):
    client = client_with_snapshot(tmp_path)

    assert client.get("/api/v1/analytics/AAPL").status_code == 404
    assert client.get("/api/v1/analytics/ENR.DE?window=30").status_code == 422


def test_data_status_refers_to_same_snapshot(tmp_path):
    client = client_with_snapshot(tmp_path)

    status = client.get("/api/v1/data/status").json()
    analytics = client.get("/api/v1/analytics/ENR.DE").json()

    assert status["snapshot_id"] == analytics["metadata"]["snapshot_id"]
    assert status["as_of"] == "2026-12-08"
