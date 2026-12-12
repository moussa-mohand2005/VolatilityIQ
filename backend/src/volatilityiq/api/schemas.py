"""Stable API response contract and explicit financial units."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field


class Point(BaseModel):
    date: date
    value: float | None


class Summary(BaseModel):
    current: float | None
    median: float | None
    percentile: float | None
    difference_percentage_points: float | None
    regime: str | None
    reason: str | None
    quantiles: dict[str, float] | None
    interpretation_fr: str
    mean: float | None = None
    difference_vs_mean_pp: float | None = None


class Metadata(BaseModel):
    snapshot_id: str
    as_of: date
    volatility_date: date | None = None
    last_price_date: date | None = None
    provider: str
    currency: str
    adjustment_method: str
    window_sessions: Literal[20, 30, 60, 90, 120, 252]
    annualization_factor: int
    volatility_unit: str
    reference_start: date | None
    reference_end: date | None
    reference_count: int
    metric_version: str
    warnings: list[str]


class Benchmark(BaseModel):
    symbol: str
    name: str
    volatility: float | None


class WindowProfile(BaseModel):
    window: int
    current: float | None
    as_of: date | None
    quantiles: dict[str, float] | None
    minimum: float | None
    maximum: float | None


class RiskDetails(BaseModel):
    estimators: dict[str, list[Point]]
    cone: list[WindowProfile]
    return_statistics: dict[str, float | None]


class AnalyticsResponse(BaseModel):
    symbol: str
    metadata: Metadata
    summary: Summary
    price_series: list[Point]
    volatility_series: list[Point]
    reference_distribution: list[float]
    return_series: list[Point]
    benchmarks: list[Benchmark]
    details: RiskDetails | None = None


class DataStatus(BaseModel):
    snapshot_id: str
    as_of: date
    retrieved_at: datetime
    provider: str
    row_count: int
    missing_sessions: dict[str, list[date]]
    stale: bool
    available_symbols: list[str] = Field(default_factory=list)
    latest_observations: dict[str, date] = Field(default_factory=dict)


class RegimePoint(BaseModel):
    date: date
    volatility: float | None
    reference_count: int
    reference_start: date | None
    reference_end: date | None
    percentile: float | None
    z_score: float | None
    robust_z: float | None
    regime: str | None
    source_snapshot_id: str | None = None
    source_retrieved_at: datetime | None = None


class RegimeAlert(BaseModel):
    date: date
    kind: Literal["regime_change", "high_percentile", "robust_anomaly"]
    regime: str
    value: float
    threshold: float | None


class RegimeTransition(BaseModel):
    date: date
    previous: str
    current: str
    previous_sessions: int
    volatility: float


class StressPeriod(BaseModel):
    start: date
    end: date
    sessions: int
    peak_volatility: float


class RegimeMonitorResponse(BaseModel):
    symbol: str
    snapshot_id: str
    provider: str
    source_vintage_retrieved_at: datetime
    mode: Literal["as_known", "reconstructed"]
    regime_boundaries: tuple[float, float, float, float]
    annualization_factor: int
    analysis_end: date
    window_sessions: int
    reference_years: int
    classification_min_observations: int
    percentile_alert: float
    robust_z_alert: float
    current: RegimePoint | None
    timeline: list[RegimePoint]
    classified_sessions: int
    distribution: dict[str, int]
    alerts: list[RegimeAlert]
    transitions: list[RegimeTransition]
    stress_periods: list[StressPeriod]
