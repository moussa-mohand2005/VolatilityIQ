from datetime import UTC, date, datetime
from io import BytesIO

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from PIL import Image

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
    assert result["metadata"]["volatility_date"] == "2026-12-08"
    assert [point["date"] for point in result["return_series"]] == [
        point["date"] for point in result["price_series"]
    ]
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


def test_report_exports_keep_the_same_results_after_publication_disappears(tmp_path):
    client = client_with_snapshot(tmp_path)
    url = "/api/v1/reports"
    context = {"symbol": "ENR.DE", "start": "2026-01-01", "end": "2026-10-01", "language": "en"}
    response = client.post(url, json={**context, "kind": "volatility", "metrics": ["current", "percentile"],
                                      "chart": "volatility", "annualization_factor": 365})
    assert response.status_code == 201
    result = response.json()
    assert result["title"] == "Volatility analysis"
    assert [metric["key"] for metric in result["metrics"]] == ["current", "percentile"]
    assert result["chart"]["series"][0]["labels"][-1] == "2026-10-01"
    analytics = client.get("/api/v1/analytics/ENR.DE?end=2026-10-01&reference_years=5&annualization_factor=365")
    assert result["parameters"]["annualization_factor"] == 365
    assert result["metrics"][0]["value"] == analytics.json()["summary"]["current"]
    risk = client.post(url, json={**context, "kind": "risk", "chart": "drawdown"})
    assert risk.status_code == 201
    detail = client.get("/api/v1/analytics/ENR.DE", params={
        "start": context["start"], "end": context["end"], "detail": True,
    }).json()["details"]["return_statistics"]
    risk_metrics = {metric["key"]: metric["value"] for metric in risk.json()["metrics"]}
    assert risk_metrics["minimum"] == detail["minimum"]
    assert risk_metrics["maximum"] == detail["maximum"]
    assert client.post(url, json={**context, "kind": "quality", "chart": "quality"}).status_code == 201
    portfolio = client.post(url, json={**context, "kind": "portfolio", "chart": "performance",
                                       "allocations": [{"symbol": "ENR.DE", "weight": 100}]})
    assert portfolio.status_code == 201
    assert any(metric["key"] == "var_95" for metric in portfolio.json()["metrics"])
    assert client.post(url, json={**context, "kind": "volatility", "chart": "performance"}).status_code == 422

    (tmp_path / "current.json").unlink()
    url = f'{url}/{result["id"]}'
    assert client.get(url).json() == result
    assert client.get(f"{url}/export/json").json() == result
    assert result["snapshot_id"] in client.get(f"{url}/export/csv").text
    assert client.get(f"{url}/export/pdf").content.startswith(b"%PDF-")
    workbook = load_workbook(BytesIO(client.get(f"{url}/export/xlsx").content))
    assert workbook["Metrics"]["C2"].value == pytest.approx(result["metrics"][0]["value"], rel=1e-15)
    assert dict(workbook["Report"].values)["annualization_factor"] == 365
    with Image.open(BytesIO(client.get(f"{url}/export/png").content)) as chart:
        assert chart.format == "PNG" and chart.size == (1200, 630)
    assert len(client.get("/api/v1/reports").json()) == 4


def test_comparison_and_portfolio_share_validated_sessions(tmp_path):
    client = client_with_snapshot(tmp_path)
    query = "start=2026-01-01&end=2026-10-01&symbols=ENR.DE&symbols=S92.DE&benchmark=ENR.DE"
    compare = client.get(f"/api/v1/comparisons?{query}")
    assert compare.status_code == 200
    assets = compare.json()
    portfolio = {
        "start": "2026-01-01", "end": "2026-10-01",
        "allocations": [{"symbol": "ENR.DE", "weight": 75, "shock": -10},
                        {"symbol": "S92.DE", "weight": 25, "shock": 10}],
    }
    response = client.post("/api/v1/portfolio", json=portfolio)
    assert response.status_code == 200
    result = response.json()
    assert result["snapshot_id"] == assets["snapshot_id"]
    assert result["sessions"] == assets["sessions"] > 20
    assert result["effective_end"] == "2026-10-01"
    assert result["shock"] == -0.05
    assert result["risk"]["var_95"] is not None
    assert assets["rows"][0]["beta"] == pytest.approx(1, rel=1e-14)
    shifted = client.get(f"/api/v1/comparisons?{query}&annualization_factor=365").json()
    assert shifted["rows"][0]["window_volatility"] == pytest.approx(
        assets["rows"][0]["window_volatility"] * (365 / 252) ** 0.5,
    )
    assert shifted["correlation"] == assets["correlation"]
    portfolio["allocations"][0]["weight"] = 70
    assert client.post("/api/v1/portfolio", json=portfolio).status_code == 422


def test_regime_history_has_no_future_dependency_and_agrees_with_overview(tmp_path):
    client = client_with_snapshot(tmp_path)
    base = "/api/v1/regimes/ENR.DE?start=2026-01-01&reference_years=3&window=20&mode=reconstructed"
    end = "2026-10-01"
    full = client.get(base).json()
    prefix = client.get(f"{base}&end={end}").json()
    assert prefix["timeline"] == [row for row in full["timeline"] if row["date"] <= end]
    assert prefix["alerts"] == [row for row in full["alerts"] if row["date"] <= end]
    assert prefix["classified_sessions"] > 0
    assert all(not row["reference_end"] or row["reference_end"] < row["date"]
               for row in full["timeline"])
    overview = client.get(f"/api/v1/analytics/ENR.DE?window=20&end={end}").json()
    assert prefix["current"]["percentile"] == overview["summary"]["percentile"]
    assert client.get(base + "&percentile_alert=101").status_code == 422


def test_custom_regime_boundaries_are_shared_and_validated(tmp_path):
    client = client_with_snapshot(tmp_path)
    params = {"end": "2026-10-01"}
    original = client.get("/api/v1/analytics/ENR.DE", params=params).json()
    percentile = original["summary"]["percentile"]
    assert percentile > 0
    boundaries = [percentile * fraction for fraction in (0.1, 0.2, 0.3, 0.4)]
    params["regime_boundary"] = boundaries
    analytics = client.get("/api/v1/analytics/ENR.DE", params=params)
    history = client.get("/api/v1/regimes/ENR.DE", params={**params, "mode": "reconstructed"})
    assert analytics.json()["summary"]["regime"] == "exceptional"
    assert history.json()["current"]["regime"] == "exceptional"
    assert history.json()["regime_boundaries"] == boundaries
    assert analytics.json()["summary"]["percentile"] == percentile
    params["regime_boundary"] = [90, 25, 75, 10]
    assert client.get("/api/v1/analytics/ENR.DE", params=params).status_code == 422
    assert client.get("/api/v1/regimes/ENR.DE", params=params).status_code == 422


def test_annualization_scales_risk_levels_but_preserves_ranks_and_daily_returns(tmp_path):
    client = client_with_snapshot(tmp_path)
    factor = 365
    scale = (factor / 252) ** 0.5
    analytics = "/api/v1/analytics/ENR.DE?detail=true"
    monitor = "/api/v1/regimes/ENR.DE?mode=reconstructed"
    base = client.get(analytics).json()
    adjusted = client.get(f"{analytics}&annualization_factor={factor}").json()
    history = client.get(f"{monitor}&annualization_factor={factor}").json()
    assert adjusted["metadata"]["annualization_factor"] == factor
    assert adjusted["summary"]["current"] == base["summary"]["current"] * scale
    assert history["current"]["volatility"] == adjusted["summary"]["current"]
    assert adjusted["summary"]["percentile"] == base["summary"]["percentile"]
    assert adjusted["return_series"] == base["return_series"]
    assert adjusted["details"]["cone"][0]["current"] == base["details"]["cone"][0]["current"] * scale
    portfolio = {"start": "2026-10-01", "end": "2026-12-08",
                 "allocations": [{"symbol": "ENR.DE", "weight": 100}]}
    original = client.post("/api/v1/portfolio", json=portfolio).json()
    shifted = client.post("/api/v1/portfolio", json={**portfolio, "annualization_factor": factor}).json()
    assert shifted["risk"]["volatility"] == pytest.approx(shifted["constituents"][0]["risk_contribution"])
    assert abs(shifted["risk"]["volatility"] / original["risk"]["volatility"] - scale) < 1e-12
    assert shifted["risk"]["var_95"] == original["risk"]["var_95"]


def test_regimes_preserve_same_day_vintage_when_later_refresh_revises_prices(tmp_path):
    first = refresh_snapshot(
        tmp_path, SyntheticProvider(), start="2024-01-02",
        now_utc=datetime(2026, 12, 8, 20, tzinfo=UTC),
    )
    client = TestClient(create_app(tmp_path))
    base = "/api/v1/regimes/ENR.DE?start=2026-12-07"
    initial = client.get(f"{base}&end=2026-12-08").json()
    assert initial["mode"] == "as_known"
    assert initial["timeline"][0]["volatility"] is None
    assert initial["current"]["source_snapshot_id"] == first.snapshot_id
    assert initial["current"]["regime"] is not None

    class RevisedProvider(SyntheticProvider):
        def fetch_raw(self, symbol, start, end):
            prices = super().fetch_raw(symbol, start, end)
            price_columns = ["Open", "High", "Low", "Close", "Adj Close"]
            prices.loc[prices.index[-1], price_columns] *= 1.3
            return prices

    refresh_snapshot(
        tmp_path, RevisedProvider(), start="2024-01-02",
        now_utc=datetime(2026, 12, 9, 20, tzinfo=UTC),
    )
    updated = client.get(base).json()
    assert updated["timeline"][:2] == initial["timeline"]
    assert updated["current"]["source_snapshot_id"] is None
    assert updated["alerts"] == initial["alerts"] == []
    reconstructed = client.get(f"{base}&end=2026-12-08&mode=reconstructed").json()
    assert reconstructed["current"]["volatility"] != initial["current"]["volatility"]


def test_advanced_risk_uses_only_data_through_selected_end(tmp_path):
    client = client_with_snapshot(tmp_path)
    end = "2026-10-01"
    response = client.get(f"/api/v1/analytics/ENR.DE?window=90&end={end}&detail=true")
    assert response.status_code == 200
    result = response.json()
    assert result["metadata"]["volatility_date"] == end
    assert result["summary"]["mean"] is not None
    assert [row["window"] for row in result["details"]["cone"]] == [20, 30, 60, 90, 120, 252]
    assert all(row["as_of"] <= end for row in result["details"]["cone"])
    assert all(points[-1]["date"] == end for points in result["details"]["estimators"].values())


def test_operations_reports_published_counts_and_file_sizes(tmp_path):
    client = client_with_snapshot(tmp_path)
    report = client.get("/api/v1/data/operations").json()
    status = client.get("/api/v1/data/status").json()
    assert report["snapshot_id"] == status["snapshot_id"]
    assert sum(row["records"] for row in report["instruments"]) == status["row_count"]
    assert all(row["bytes"] > 0 for row in report["artifacts"])
    layers = {layer["layer"]: layer for layer in report["storage_layers"]}
    assert layers["bronze"]["files"] == 2
    assert layers["bronze"]["records"] == layers["silver"]["records"] == layers["gold"]["records"]
    assert layers["serving"]["records"] is None
    gold = next(entry for entry in report["catalog"] if entry["relation"] == "gold_daily_risk")
    assert gold["artifact"] == "gold.parquet" and gold["records"] == layers["gold"]["records"]


def test_benchmark_snapshot_alignment_and_portfolio_exposures(tmp_path):
    class ProviderWithBenchmarks(SyntheticProvider):
        benchmark_symbols = ("^GDAXI", "^STOXX")

        def fetch_raw(self, symbol, start, end):
            frame = super().fetch_raw(symbol, start, end)
            return frame.iloc[:-1] if symbol == "^STOXX" else frame

    refresh_snapshot(
        tmp_path, ProviderWithBenchmarks(), start="2024-01-02",
        now_utc=datetime(2026, 12, 9, 12, tzinfo=UTC),
    )
    client = TestClient(create_app(tmp_path))
    result = client.get("/api/v1/analytics/ENR.DE?window=20").json()
    benchmarks = {entry["symbol"]: entry["volatility"] for entry in result["benchmarks"]}
    assert benchmarks["^GDAXI"] == result["summary"]["current"]
    assert benchmarks["^STOXX"] is None
    allocation = client.post("/api/v1/portfolio", json={
        "start": "2026-01-01", "end": "2026-10-01",
        "allocations": [{"symbol": "ENR.DE", "weight": 60}, {"symbol": "^STOXX", "weight": 40}],
    }).json()
    assert allocation["exposures"] == {
        "market": {"DE": 60, "EUROPE": 40},
        "sector": {"industrials": 60, "broad_index": 40},
        "currency": {"EUR": 100},
    }
    assert allocation["constituents"][1]["sector"] is None


def test_bad_symbol_and_window_are_rejected(tmp_path):
    client = client_with_snapshot(tmp_path)

    assert client.get("/api/v1/analytics/AAPL").status_code == 404
    assert client.get("/api/v1/analytics/ENR.DE?window=31").status_code == 422


def test_data_status_refers_to_same_snapshot(tmp_path):
    client = client_with_snapshot(tmp_path)

    status = client.get("/api/v1/data/status").json()
    analytics = client.get("/api/v1/analytics/ENR.DE").json()

    assert status["snapshot_id"] == analytics["metadata"]["snapshot_id"]
    assert status["as_of"] == "2026-12-08"


def test_default_app_uses_configured_data_directory(tmp_path, monkeypatch):
    refresh_snapshot(
        tmp_path, SyntheticProvider(), start="2024-01-02",
        now_utc=datetime(2026, 12, 9, 12, tzinfo=UTC),
    )
    monkeypatch.setenv("VOLATILITYIQ_DATA_DIR", str(tmp_path))

    response = TestClient(create_app()).get("/health/ready")

    assert response.status_code == 200
