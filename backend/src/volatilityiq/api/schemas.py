"""Stable API response contract and explicit financial units."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel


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


class Metadata(BaseModel):
    snapshot_id: str
    as_of: date
    provider: str
    currency: str
    adjustment_method: str
    window_sessions: Literal[20, 60, 120]
    annualization_factor: int
    volatility_unit: str
    reference_start: date | None
    reference_end: date | None
    reference_count: int
    metric_version: str
    warnings: list[str]


class AnalyticsResponse(BaseModel):
    symbol: str
    metadata: Metadata
    summary: Summary
    price_series: list[Point]
    volatility_series: list[Point]
    reference_distribution: list[float]


class DataStatus(BaseModel):
    snapshot_id: str
    as_of: date
    retrieved_at: datetime
    provider: str
    row_count: int
    missing_sessions: dict[str, list[date]]
    stale: bool
