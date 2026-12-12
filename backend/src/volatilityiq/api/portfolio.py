"""Read-only multi-instrument analytics on one published snapshot."""

from collections import defaultdict
from collections.abc import Callable
from datetime import date
from pathlib import Path
from typing import Annotated

import duckdb
import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field, model_validator

from volatilityiq.analytics.financial import DEFAULT_ANNUALIZATION, WINDOWS, summarize_reference
from volatilityiq.analytics.portfolios import (
    common_block,
    drawdown,
    equity_curve,
    portfolio_metrics,
    risk_statistics,
)
from volatilityiq.instruments import INSTRUMENTS
from volatilityiq.quality.daily import expected_sessions


class Allocation(BaseModel):
    symbol: str
    weight: float = Field(gt=0, le=100)
    shock: float = Field(default=0, ge=-100, le=100)


class PortfolioRequest(BaseModel):
    start: date
    end: date
    allocations: list[Allocation] = Field(min_length=1, max_length=len(INSTRUMENTS))
    annualization_factor: int = Field(default=DEFAULT_ANNUALIZATION, ge=1, le=366)

    @model_validator(mode="after")
    def check_allocations(self):
        symbols = {item.symbol for item in self.allocations}
        if len(symbols) != len(self.allocations) or not symbols <= INSTRUMENTS.keys():
            raise ValueError("portfolio symbols must be unique and available in the registry")
        if abs(sum(item.weight for item in self.allocations) - 100) > 0.00001:
            raise ValueError("weights must add to 100 percent")
        return self


def _panel(snapshot: Path, manifest: dict, symbols: list[str], start: date, end: date) -> pd.DataFrame:
    if start > end or end > date.fromisoformat(manifest["as_of"]):
        raise HTTPException(422, detail={"code": "INVALID_DATE_RANGE"})
    with duckdb.connect(str(snapshot / "analytics.duckdb"), read_only=True) as con:
        quotes = con.execute(
            "SELECT symbol, trading_date, log_return FROM gold_daily_risk "
            "WHERE symbol IN (SELECT unnest(?)) AND trading_date <= ?", [symbols, end],
        ).df()
    if quotes.empty:
        return pd.DataFrame(columns=symbols, index=pd.DatetimeIndex([]), dtype=float)
    first = min(start, quotes["trading_date"].min().date())
    return quotes.pivot(index="trading_date", columns="symbol", values="log_return").reindex(
        index=expected_sessions(first, end), columns=symbols,
    )


def _series(frame: pd.Series) -> list[dict]:
    return [{"date": day.date(), "value": float(value) if np.isfinite(value) else None}
            for day, value in frame.items()]


def _context(manifest: dict, block: pd.DataFrame) -> dict:
    return {"snapshot_id": manifest["snapshot_id"], "provider": manifest["provider"],
            "effective_start": block.index[0].date() if len(block) else None,
            "effective_end": block.index[-1].date() if len(block) else None,
            "sessions": len(block)}


def _correlation(block: pd.DataFrame) -> dict:
    matrix = block.corr()
    return {symbol: {other: None if pd.isna(value) else float(value) for other, value in row.items()}
            for symbol, row in matrix.to_dict().items()}


def compare_snapshot(
    snapshot: Path, manifest: dict, start: date, end: date, symbols: list[str],
    window: int, reference_years: int, benchmark: str | None,
    annualization_factor: int = DEFAULT_ANNUALIZATION,
) -> dict:
    if len(set(symbols)) != len(symbols) or not set(symbols) <= INSTRUMENTS.keys():
        raise HTTPException(422, detail={"code": "INVALID_INSTRUMENTS"})
    if window not in WINDOWS or (benchmark is not None and benchmark not in symbols):
        raise HTTPException(422, detail={"code": "INVALID_COMPARISON_PARAMETERS"})
    history = _panel(snapshot, manifest, symbols, start, end)
    block = common_block(np.expm1(history.loc[pd.Timestamp(start):]))
    end_of_sample = block.index[-1].date() if len(block) else None
    vol_history = history.rolling(window, min_periods=window).std() * np.sqrt(annualization_factor)
    benchmark_values = block[benchmark] if benchmark else None
    benchmark_variance = benchmark_values.var() if benchmark_values is not None else None
    benchmark_vol = vol_history.loc[pd.Timestamp(end_of_sample), benchmark] if benchmark and end_of_sample else None
    rows = []
    for symbol in symbols:
        risk = risk_statistics(block[symbol], annualization_factor)
        summary = summarize_reference(vol_history[symbol], end_of_sample, years=reference_years) if end_of_sample else None
        exact = summary is not None and summary.current_date == end_of_sample
        vol = summary.current if exact else None
        rows.append({"symbol": symbol, "name": INSTRUMENTS[symbol].name, "risk": risk,
                     "window_volatility": vol, "percentile": summary.percentile if exact else None,
                     "beta": float(block[symbol].cov(benchmark_values) / benchmark_variance)
                     if benchmark_variance is not None and benchmark_variance > 0 else None,
                     "relative_volatility": float(vol / benchmark_vol)
                     if vol is not None and benchmark_vol is not None and benchmark_vol > 0 else None,
                     "performance": _series(equity_curve(block[symbol])),
                     "volatility_series": _series(vol_history[symbol].loc[pd.Timestamp(start):]),
                     "rolling_correlation": _series(block[symbol].rolling(window).corr(benchmark_values))
                     if benchmark_values is not None and len(block) else []})
    return {**_context(manifest, block), "benchmark": benchmark, "rows": rows, "correlation": _correlation(block),
            "annualization_factor": annualization_factor}


def simulate_snapshot(snapshot: Path, manifest: dict, request: PortfolioRequest) -> dict:
    weights = pd.Series({item.symbol: item.weight / 100 for item in request.allocations})
    history = _panel(snapshot, manifest, list(weights.index), request.start, request.end)
    block = common_block(np.expm1(history.loc[pd.Timestamp(request.start):]))
    curve, risk, contributions = portfolio_metrics(block, weights, request.annualization_factor)
    constituents = []
    exposures = {field: defaultdict(float) for field in ("market", "sector", "currency")}
    for item in request.allocations:
        asset = INSTRUMENTS[item.symbol]
        constituents.append({
            "symbol": item.symbol, "name": asset.name, "weight": item.weight,
            "shock": item.shock, "asset_type": asset.asset_type, "currency": asset.currency,
            "market": asset.market, "sector": asset.sector,
            "risk_contribution": contributions[item.symbol],
        })
        exposures["market"][asset.market] += item.weight
        exposures["sector"][asset.sector or "broad_index"] += item.weight
        exposures["currency"][asset.currency] += item.weight
    shock = sum(item.weight * item.shock for item in request.allocations) / 10000
    return {**_context(manifest, block), "risk": risk, "constituents": constituents, "shock": shock,
            "exposures": {field: dict(groups) for field, groups in exposures.items()},
            "annualization_factor": request.annualization_factor,
            "series": _series(curve), "drawdown": _series(drawdown(curve)), "correlation": _correlation(block)}


def portfolio_router(published: Callable[[], tuple[Path, dict]]) -> APIRouter:
    router = APIRouter(prefix="/api/v1", tags=["multi-asset analysis"])

    @router.get("/comparisons")
    def compare(start: date, end: date, symbols: Annotated[list[str], Query(min_length=2, max_length=4)],
                window: int = 20, reference_years: int = Query(5, ge=1, le=5),
                benchmark: str | None = None,
                annualization_factor: Annotated[int, Query(ge=1, le=366)] = DEFAULT_ANNUALIZATION):
        return compare_snapshot(*published(), start, end, symbols, window, reference_years,
                                benchmark, annualization_factor)

    @router.post("/portfolio")
    def simulate(request: PortfolioRequest):
        return simulate_snapshot(*published(), request)

    return router
