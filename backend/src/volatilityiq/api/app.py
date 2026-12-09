"""Versioned read-only HTTP service over a published DuckDB snapshot."""

import json
from datetime import UTC, date, datetime
from pathlib import Path

import duckdb
import pandas as pd
from fastapi import FastAPI, HTTPException, Query

from volatilityiq.analytics.financial import summarize_reference
from volatilityiq.api.schemas import AnalyticsResponse, DataStatus, Metadata, Point, Summary
from volatilityiq.quality.daily import latest_completed_session
from volatilityiq.storage.snapshots import current_snapshot

INSTRUMENTS = {
    "ENR.DE": "Siemens Energy",
    "S92.DE": "SMA Solar Technology",
}


def _published(root: Path) -> tuple[Path, dict]:
    try:
        snapshot = current_snapshot(root)
        manifest = json.loads((snapshot / "manifest.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=503,
            detail={"code": "SNAPSHOT_UNAVAILABLE", "message": "Aucune donnée publiée disponible."},
        ) from exc
    return snapshot, manifest


def _number(value: object) -> float | None:
    return None if pd.isna(value) else float(value)


def _interpret(summary: Summary) -> str:
    if summary.current is None:
        return "Volatilité indisponible : historique valide insuffisant."
    if summary.median is None:
        return "Comparaison historique indisponible : échantillon de référence insuffisant."
    return (
        f"La volatilité annualisée actuelle est de {summary.current * 100:.1f} %, "
        f"contre une médiane historique de {summary.median * 100:.1f} % "
        f"({summary.difference_percentage_points:+.1f} points), "
        f"au {summary.percentile:.0f}e percentile de sa période de référence."
    )


def create_app(data_root: Path = Path("data")) -> FastAPI:
    app = FastAPI(title="VolatilityIQ API", version="1.0.0")
    root = Path(data_root)

    @app.get("/health/live")
    def live() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready() -> dict[str, str]:
        _published(root)
        return {"status": "ready"}

    @app.get("/api/v1/instruments")
    def instruments() -> list[dict[str, str]]:
        return [{"symbol": key, "name": value, "currency": "EUR"}
                for key, value in INSTRUMENTS.items()]

    @app.get("/api/v1/data/status", response_model=DataStatus)
    def data_status() -> DataStatus:
        _, manifest = _published(root)
        as_of = date.fromisoformat(manifest["as_of"])
        return DataStatus(
            snapshot_id=manifest["snapshot_id"], as_of=as_of,
            retrieved_at=datetime.fromisoformat(manifest["retrieved_at"]),
            provider=manifest["provider"], row_count=manifest["row_count"],
            missing_sessions=manifest["missing_sessions"],
            stale=as_of < latest_completed_session(datetime.now(UTC)),
        )

    @app.get("/api/v1/analytics/{symbol}", response_model=AnalyticsResponse)
    def analytics(
        symbol: str,
        start: date | None = None,
        end: date | None = None,
        window: int = Query(default=20),
        reference_years: int = Query(default=3, ge=1, le=5),
    ) -> AnalyticsResponse:
        if symbol not in INSTRUMENTS:
            raise HTTPException(status_code=404, detail={"code": "UNKNOWN_INSTRUMENT"})
        if window not in (20, 60, 120):
            raise HTTPException(status_code=422, detail={"code": "INVALID_WINDOW"})
        snapshot, manifest = _published(root)
        as_of = date.fromisoformat(manifest["as_of"])
        analysis_end = end or as_of
        analysis_start = start or (pd.Timestamp(analysis_end) - pd.DateOffset(years=1)).date()
        if analysis_start > analysis_end or analysis_end > as_of:
            raise HTTPException(status_code=422, detail={"code": "INVALID_DATE_RANGE"})
        with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
            prices = con.execute(
                "SELECT trading_date, adjusted_close FROM silver_daily_prices "
                "WHERE symbol = ? ORDER BY trading_date", [symbol]
            ).df()
            risk = con.execute(
                f"SELECT trading_date, volatility_{window} AS volatility "
                "FROM gold_daily_risk WHERE symbol = ? ORDER BY trading_date", [symbol]
            ).df()
        if prices.empty:
            raise HTTPException(status_code=404, detail={"code": "NO_DATA"})
        risk_index = pd.DatetimeIndex(risk["trading_date"])
        volatility = pd.Series(risk["volatility"].to_numpy(), index=risk_index)
        reference = summarize_reference(volatility, analysis_end, years=reference_years)
        summary = Summary(
            current=reference.current, median=reference.median,
            percentile=reference.percentile,
            difference_percentage_points=(
                100 * (reference.current - reference.median)
                if reference.current is not None and reference.median is not None else None
            ),
            regime=reference.regime, reason=reference.reason,
            quantiles=reference.quantiles, interpretation_fr="",
        )
        summary.interpretation_fr = _interpret(summary)
        lower, upper = pd.Timestamp(analysis_start), pd.Timestamp(analysis_end)
        price_rows = prices.loc[
            (prices["trading_date"] >= lower) & (prices["trading_date"] <= upper)
        ]
        risk_rows = risk.loc[(risk_index >= lower) & (risk_index <= upper)]
        reference_values = volatility.loc[
            (volatility.index >= pd.Timestamp(reference.current_date) - pd.DateOffset(years=reference_years))
            & (volatility.index < pd.Timestamp(reference.current_date))
        ].dropna().tolist() if reference.current_date else []
        warnings = [
            f"{len(manifest['missing_sessions'].get(symbol, []))} séances absentes"
        ] if manifest["missing_sessions"].get(symbol) else []
        if as_of < latest_completed_session(datetime.now(UTC)):
            warnings.append("Données périmées")
        return AnalyticsResponse(
            symbol=symbol,
            metadata=Metadata(
                snapshot_id=manifest["snapshot_id"], as_of=as_of,
                provider=manifest["provider"], currency="EUR",
                adjustment_method="Yahoo adjusted close", window_sessions=window,
                annualization_factor=252, volatility_unit="decimal_fraction",
                reference_start=reference.reference_start,
                reference_end=reference.reference_end,
                reference_count=reference.count, metric_version="realized-v1", warnings=warnings,
            ),
            summary=summary,
            price_series=[Point(date=row.trading_date, value=_number(row.adjusted_close))
                          for row in price_rows.itertuples()],
            volatility_series=[Point(date=row.trading_date, value=_number(row.volatility))
                               for row in risk_rows.itertuples()],
            reference_distribution=[float(value) for value in reference_values],
        )

    return app


app = create_app()
