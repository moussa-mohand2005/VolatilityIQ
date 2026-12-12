"""Snapshot analytics and authenticated operator job submission."""

import json
import math
import os
from collections.abc import Callable
from contextlib import AbstractContextManager, nullcontext
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

import duckdb
import pandas as pd
from fastapi import FastAPI, HTTPException, Query

from volatilityiq.analytics.advanced import ewma_volatility, range_volatilities
from volatilityiq.analytics.financial import (
    DEFAULT_ANNUALIZATION,
    DEFAULT_REGIME_BOUNDARIES,
    WINDOWS,
    RegimeBoundaries,
    rolling_volatility,
    summarize_reference,
    validate_regime_boundaries,
)
from volatilityiq.analytics.regimes import (
    MIN_REFERENCE_OBSERVATIONS,
    archived_regime_monitor,
    regime_monitor,
)
from volatilityiq.api.admin import admin_router
from volatilityiq.api.portfolio import portfolio_router
from volatilityiq.api.reports import reports_router
from volatilityiq.api.schemas import (
    AnalyticsResponse,
    Benchmark,
    DataStatus,
    Metadata,
    Point,
    RegimeMonitorResponse,
    RiskDetails,
    Summary,
    WindowProfile,
)
from volatilityiq.ingestion.scheduler import read_scheduler
from volatilityiq.instruments import BENCHMARKS, EQUITIES
from volatilityiq.quality.daily import expected_sessions, latest_completed_session
from volatilityiq.storage.inventory import snapshot_inventory
from volatilityiq.storage.performance import pipeline_performance
from volatilityiq.storage.runs import (
    QualityHistoryEntry,
    RunRecord,
    RunSummary,
    list_runs,
    read_run,
)
from volatilityiq.storage.snapshots import current_snapshot, same_day_vintages
from volatilityiq.storage.warehouse import published_lineage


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


def _regime_boundaries(values: list[float] | None) -> RegimeBoundaries:
    if values is None:
        return DEFAULT_REGIME_BOUNDARIES
    try:
        return validate_regime_boundaries(values)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail={"code": "INVALID_REGIME_BOUNDARIES"}) from exc


def _volatility_sql(columns: set[str], window: int) -> str:
    """Read the materialized metric, or derive it for snapshots from older versions."""
    column = f"volatility_{window}"
    if column in columns:
        return column
    frame = f"(PARTITION BY symbol ORDER BY trading_date ROWS {window - 1} PRECEDING)"
    return (
        f"CASE WHEN count(log_return) OVER {frame} = {window} "
        f"THEN stddev_samp(log_return) OVER {frame} * sqrt(252) END"
    )


def _regime_volatility(snapshot: Path, symbol: str, window: int, end: date) -> pd.Series:
    with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
        columns = {row[0] for row in con.execute("DESCRIBE gold_daily_risk").fetchall()}
        expression = _volatility_sql(columns, window)
        rows = con.execute(
            f"SELECT trading_date, {expression} AS volatility FROM gold_daily_risk "
            "WHERE symbol = ? AND trading_date <= ? ORDER BY trading_date",
            [symbol, end],
        ).df()
    return rows.set_index("trading_date")["volatility"]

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


def _risk_details(prices, returns, start, end, window, reference_years, scale) -> RiskDetails:
    sessions = expected_sessions(prices["trading_date"].min().date(), end)
    daily = prices.set_index("trading_date").reindex(sessions)
    returns = returns.reindex(sessions)
    estimators = range_volatilities(daily, window)
    estimators["ewma"] = ewma_volatility(returns, window)
    cone = []
    for horizon in WINDOWS:
        series = rolling_volatility(daily["adjusted_close"], sessions, horizon) * scale
        profile = summarize_reference(series, end, years=reference_years)
        sample = series.loc[profile.reference_start:profile.reference_end] if profile.quantiles else None
        cone.append(WindowProfile(
            window=horizon, current=profile.current, as_of=profile.current_date,
            quantiles=profile.quantiles,
            minimum=_number(sample.min()) if sample is not None else None,
            maximum=_number(sample.max()) if sample is not None else None,
        ))
    values = returns.loc[pd.Timestamp(start):pd.Timestamp(end)].dropna()
    return RiskDetails(
        estimators={name: [Point(date=day.date(), value=_number(value * scale))
                           for day, value in series.loc[pd.Timestamp(start):].items()]
                    for name, series in estimators.items()},
        cone=cone,
        return_statistics={
            "count": len(values), "mean": _number(values.mean()),
            "std": _number(values.std()), "skew": _number(values.skew()),
            "kurtosis_excess": _number(values.kurt()),
            "minimum": _number(values.min()), "maximum": _number(values.max()),
        },
    )


def create_app(
    data_root: Path | None = None,
    *,
    archived_directory: Callable[[Path], AbstractContextManager[Path]] = nullcontext,
    scheduler_timeout: timedelta = timedelta(minutes=5),
) -> FastAPI:
    app = FastAPI(title="VolatilityIQ API", version="1.0.0", openapi_url="/api/v1/openapi.json")
    root = Path(data_root) if data_root is not None else Path(
        os.getenv("VOLATILITYIQ_DATA_DIR", "data")
    )
    app.include_router(admin_router(root))
    app.include_router(portfolio_router(lambda: _published(root)))

    @app.get("/health/live")
    def live() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/health/ready")
    def ready() -> dict[str, str]:
        snapshot, _ = _published(root)
        try:
            with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
                con.execute("SELECT trading_date FROM gold_daily_risk LIMIT 1").fetchone()
        except duckdb.Error as exc:
            raise HTTPException(status_code=503, detail={"code": "DATABASE_UNAVAILABLE"}) from exc
        return {"status": "ready"}

    @app.get("/api/v1/data/operations")
    def operations() -> dict:
        snapshot, manifest = _published(root)
        try:
            with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
                symbols = con.execute(
                    "SELECT symbol, count(*) AS records, min(trading_date), max(trading_date) "
                    "FROM silver_daily_prices GROUP BY symbol ORDER BY symbol"
                ).fetchall()
                counts = {
                    "silver.parquet": sum(row[1] for row in symbols),
                    "gold.parquet": con.execute("SELECT count(*) FROM gold_daily_risk").fetchone()[0],
                }
                available = {entry[0] for entry in con.execute("SHOW TABLES").fetchall()}
                catalog = []
                relations = {
                    "silver_daily_prices": ("silver", ["symbol", "trading_date"], "silver.parquet",
                                            "Validated daily price observations"),
                    "gold_daily_risk": ("gold", ["symbol", "trading_date"], "gold.parquet",
                                        "Log returns and realized volatility"),
                    "dim_instrument": ("serving", ["symbol"], None, "Instrument registry and coverage"),
                }
                for table, (layer, key_columns, artifact, description) in relations.items():
                    if table not in available:
                        continue
                    columns = con.execute(f"DESCRIBE {table}").fetchall()
                    catalog.append({
                        "relation": table, "keys": key_columns, "layer": layer,
                        "artifact": artifact, "description": description,
                        "source": manifest["provider"], "updated_at": manifest["retrieved_at"],
                        "records": con.execute(f"SELECT count(*) FROM {table}").fetchone()[0],
                        "columns": [{"name": c[0], "type": c[1]} for c in columns],
                    })
        except duckdb.Error as exc:
            raise HTTPException(status_code=503, detail={"code": "DATABASE_UNAVAILABLE"}) from exc
        expected = latest_completed_session(datetime.now(UTC))
        artifacts, storage_layers = snapshot_inventory(snapshot, counts)
        scheduler = read_scheduler(root)
        if scheduler:
            heartbeat = datetime.fromisoformat(scheduler["heartbeat_at"])
            scheduler["active"] = datetime.now(UTC) - heartbeat < scheduler_timeout
        return {
            "snapshot_id": manifest["snapshot_id"], "provider": manifest["provider"],
            "retrieved_at": manifest["retrieved_at"], "expected_session": expected,
            "scheduler": scheduler or None,
            "transform_engine": manifest.get("transform_engine", "embedded"),
            "lineage": published_lineage(snapshot), "catalog": catalog,
            "artifacts": artifacts, "storage_layers": storage_layers,
            "instruments": [
                {"symbol": symbol, "records": records, "first_session": first, "last_session": last,
                 "missing_sessions": len(manifest["missing_sessions"].get(symbol, []))}
                for symbol, records, first, last in symbols
            ],
        }

    @app.get("/api/v1/instruments")
    def instruments() -> list[dict[str, str]]:
        return [{"symbol": key, "name": value, "currency": "EUR"}
                for key, value in EQUITIES.items()]

    @app.get("/api/v1/data/status", response_model=DataStatus)
    def data_status() -> DataStatus:
        _, manifest = _published(root)
        as_of = date.fromisoformat(manifest["as_of"])
        expected = latest_completed_session(datetime.now(UTC))
        latest = manifest.get("latest_observations", {})
        last_session_missing = any(
            as_of.isoformat() in manifest["missing_sessions"].get(symbol, []) for symbol in EQUITIES
        )
        return DataStatus(
            snapshot_id=manifest["snapshot_id"], as_of=as_of,
            retrieved_at=datetime.fromisoformat(manifest["retrieved_at"]),
            provider=manifest["provider"], row_count=manifest["row_count"],
            missing_sessions=manifest["missing_sessions"],
            stale=as_of < expected or last_session_missing,
            available_symbols=[*EQUITIES, *manifest.get("benchmarks", [])],
            latest_observations=latest,
        )

    @app.get("/api/v1/data/runs", response_model=list[RunSummary])
    def refresh_history(
        limit: int = Query(default=30, ge=1, le=100),
        before: Annotated[str | None, Query(pattern=r"^[0-9a-f]{32}$")] = None,
        status: Literal["running", "success", "failed", "interrupted"] | None = None,
    ) -> list[RunRecord]:
        runs = list_runs(root)
        if before is not None:
            position = next((index for index, run in enumerate(runs) if run.run_id == before), None)
            if position is None:
                raise HTTPException(status_code=404, detail={"code": "UNKNOWN_RUN"})
            runs = runs[position + 1:]
        if status is not None:
            runs = [run for run in runs if run.status == status]
        return runs[:limit]

    @app.get("/api/v1/data/performance")
    def performance(limit: int = Query(default=30, ge=1, le=100)) -> dict:
        return pipeline_performance(list_runs(root)[:limit])

    @app.get("/api/v1/data/quality", response_model=list[QualityHistoryEntry])
    def quality_history(symbol: str | None = None, limit: int = Query(default=30, ge=1, le=100)):
        return [QualityHistoryEntry(
            run_id=run.run_id, started_at=run.started_at, provider=run.provider, observation=entry,
        ) for run in list_runs(root)[:limit] for entry in run.quality
          if symbol is None or entry.symbol == symbol]

    @app.get("/api/v1/data/runs/{run_id}", response_model=RunRecord)
    def refresh_details(run_id: str) -> RunRecord:
        try:
            return read_run(root, run_id)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail={"code": "UNKNOWN_RUN"}) from exc
        except (OSError, ValueError) as exc:
            raise HTTPException(status_code=503, detail={"code": "RUN_NOT_READABLE"}) from exc

    @app.get("/api/v1/regimes/{symbol}", response_model=RegimeMonitorResponse)
    def regimes(
        symbol: str,
        start: date | None = None,
        end: date | None = None,
        window: int = Query(default=20),
        reference_years: int = Query(default=3, ge=1, le=5),
        percentile_alert: float = Query(default=90, gt=0, le=100),
        robust_z_alert: float = Query(default=3.5, gt=0, le=100),
        mode: Literal["as_known", "reconstructed"] = "as_known",
        regime_boundary: Annotated[list[float] | None, Query()] = None,
        annualization_factor: Annotated[int, Query(ge=1, le=366)] = DEFAULT_ANNUALIZATION,
    ) -> RegimeMonitorResponse:
        boundaries = _regime_boundaries(regime_boundary)
        scale = math.sqrt(annualization_factor / DEFAULT_ANNUALIZATION)
        if symbol not in EQUITIES:
            raise HTTPException(status_code=404, detail={"code": "UNKNOWN_INSTRUMENT"})
        if window not in WINDOWS:
            raise HTTPException(status_code=422, detail={"code": "INVALID_WINDOW"})
        snapshot, manifest = _published(root)
        as_of = date.fromisoformat(manifest["as_of"])
        analysis_end = end or as_of
        analysis_start = start or (pd.Timestamp(analysis_end) - pd.DateOffset(years=1)).date()
        if analysis_start > analysis_end or analysis_end > as_of:
            raise HTTPException(status_code=422, detail={"code": "INVALID_DATE_RANGE"})
        if mode == "as_known":
            vintages = same_day_vintages(root, symbol, manifest["provider"], analysis_end)
            history_start = min([analysis_start, *vintages])
            try:
                sessions = expected_sessions(history_start, analysis_end)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail={"code": "INVALID_DATE_RANGE"}) from exc

            def load_vintage(day):
                if day not in vintages:
                    return pd.Series(index=pd.DatetimeIndex([]), dtype=float), None, None
                path, collected = vintages[day]
                with archived_directory(path) as directory:
                    return _regime_volatility(directory, symbol, window, day) * scale, path.name, collected

            result = archived_regime_monitor(
                sessions, load_vintage, analysis_start,
                reference_years, percentile_alert, robust_z_alert, boundaries=boundaries,
            )
        else:
            values = _regime_volatility(snapshot, symbol, window, analysis_end) * scale
            if not values.empty:
                values = values.reindex(expected_sessions(values.index[0].date(), analysis_end))
            result = regime_monitor(
                values, analysis_start, reference_years, percentile_alert, robust_z_alert, boundaries=boundaries,
            )
        return RegimeMonitorResponse(
            symbol=symbol, snapshot_id=manifest["snapshot_id"], provider=manifest["provider"],
            source_vintage_retrieved_at=manifest.get("instrument_retrieved_at", {}).get(
                symbol, manifest["retrieved_at"],
            ), analysis_end=analysis_end, window_sessions=window, reference_years=reference_years,
            mode=mode, classification_min_observations=MIN_REFERENCE_OBSERVATIONS,
            percentile_alert=percentile_alert, robust_z_alert=robust_z_alert,
            regime_boundaries=boundaries,
            annualization_factor=annualization_factor,
            current=result["timeline"][-1] if result["timeline"] else None, **result,
        )

    @app.get("/api/v1/analytics/{symbol}", response_model=AnalyticsResponse)
    def analytics(
        symbol: str,
        start: date | None = None,
        end: date | None = None,
        window: int = Query(default=20),
        reference_years: int = Query(default=3, ge=1, le=5),
        detail: bool = False,
        regime_boundary: Annotated[list[float] | None, Query()] = None,
        annualization_factor: Annotated[int, Query(ge=1, le=366)] = DEFAULT_ANNUALIZATION,
    ) -> AnalyticsResponse:
        boundaries = _regime_boundaries(regime_boundary)
        scale = math.sqrt(annualization_factor / DEFAULT_ANNUALIZATION)
        if symbol not in EQUITIES:
            raise HTTPException(status_code=404, detail={"code": "UNKNOWN_INSTRUMENT"})
        if window not in WINDOWS:
            raise HTTPException(status_code=422, detail={"code": "INVALID_WINDOW"})
        snapshot, manifest = _published(root)
        as_of = date.fromisoformat(manifest["as_of"])
        analysis_end = end or as_of
        analysis_start = start or (pd.Timestamp(analysis_end) - pd.DateOffset(years=1)).date()
        if analysis_start > analysis_end or analysis_end > as_of:
            raise HTTPException(status_code=422, detail={"code": "INVALID_DATE_RANGE"})
        with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
            prices = con.execute(
                "SELECT trading_date, adjusted_close, open, high, low, close FROM silver_daily_prices "
                "WHERE symbol = ? AND trading_date <= ? ORDER BY trading_date", [symbol, analysis_end]
            ).df()
            columns = {row[0] for row in con.execute("DESCRIBE gold_daily_risk").fetchall()}
            volatility_sql = _volatility_sql(columns, window)
            risk_rows_all = con.execute(
                f"SELECT symbol, trading_date, log_return, {volatility_sql} AS volatility "
                "FROM gold_daily_risk WHERE symbol IN (?, ?, ?) AND trading_date <= ? "
                "ORDER BY trading_date", [symbol, *BENCHMARKS, analysis_end]
            ).df()
            risk_rows_all["volatility"] *= scale
            risk = risk_rows_all.loc[risk_rows_all["symbol"] == symbol]
            risk_index = pd.DatetimeIndex(risk["trading_date"])
            volatility = pd.Series(risk["volatility"].to_numpy(), index=risk_index)
            reference = summarize_reference(volatility, analysis_end, years=reference_years, boundaries=boundaries)
            index_risk = risk_rows_all.loc[
                (risk_rows_all["symbol"] != symbol)
                & (risk_rows_all["trading_date"] == pd.Timestamp(reference.current_date))
            ]
        if prices.empty:
            raise HTTPException(status_code=404, detail={"code": "NO_DATA"})
        simultaneous = index_risk.set_index("symbol")["volatility"]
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
        if reference.percentile is not None:
            summary.mean = float(pd.Series(reference_values).mean())
            summary.difference_vs_mean_pp = 100 * (reference.current - summary.mean)
        warnings = [
            f"{len(manifest['missing_sessions'].get(symbol, []))} séances absentes"
        ] if manifest["missing_sessions"].get(symbol) else []
        if as_of < latest_completed_session(datetime.now(UTC)):
            warnings.append("Données périmées")
        last_price_date = prices["trading_date"].max().date()
        if reference.current_date is not None and reference.current_date < last_price_date:
            warnings.append("La dernière clôture ne dispose pas d’une fenêtre de volatilité complète.")
        details = _risk_details(
            prices, pd.Series(risk["log_return"].to_numpy(), index=risk_index),
            analysis_start, analysis_end, window, reference_years, scale,
        ) if detail else None
        return AnalyticsResponse(
            symbol=symbol,
            metadata=Metadata(
                snapshot_id=manifest["snapshot_id"], as_of=as_of,
                volatility_date=reference.current_date,
                last_price_date=last_price_date,
                provider=manifest["provider"], currency="EUR",
                adjustment_method=manifest.get("adjustment_method", "Yahoo adjusted close"),
                window_sessions=window,
                annualization_factor=annualization_factor, volatility_unit="decimal_fraction",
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
            return_series=[Point(date=row.trading_date, value=_number(row.log_return))
                           for row in risk_rows.itertuples()],
            benchmarks=[Benchmark(symbol=code, name=name, volatility=_number(simultaneous.get(code)))
                        for code, name in BENCHMARKS.items()],
            details=details,
        )

    app.include_router(reports_router(root, lambda: _published(root), analytics, operations))
    return app


app = create_app()
