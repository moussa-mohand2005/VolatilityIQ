"""Contracts for immutable reports and their exports."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from volatilityiq.analytics.financial import (
    DEFAULT_ANNUALIZATION,
    DEFAULT_REGIME_BOUNDARIES,
    RegimeBoundaries,
    validate_regime_boundaries,
)
from volatilityiq.api.portfolio import Allocation

ReportKind = Literal["volatility", "risk", "benchmark", "portfolio", "quality"]
ChartKind = Literal["none", "volatility", "drawdown", "performance", "quality"]
Language = Literal["fr", "en"]


class ReportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: ReportKind
    language: Language = "fr"
    symbol: str
    start: date
    end: date
    window: Literal[20, 30, 60, 90, 120, 252] = 20
    reference_years: int = Field(default=5, ge=1, le=5)
    benchmark: str | None = None
    allocations: list[Allocation] = Field(default_factory=list, max_length=4)
    metrics: list[str] = Field(default_factory=list, max_length=20)
    chart: ChartKind = "none"
    regime_boundaries: RegimeBoundaries = DEFAULT_REGIME_BOUNDARIES
    annualization_factor: int = Field(default=DEFAULT_ANNUALIZATION, ge=1, le=366)

    @field_validator("regime_boundaries")
    @classmethod
    def ordered_boundaries(cls, values: RegimeBoundaries) -> RegimeBoundaries:
        return validate_regime_boundaries(values)


class Metric(BaseModel):
    key: str
    scope: str
    label: str
    value: float | str | None
    unit: Literal["fraction", "pp", "rank", "ratio", "count", "text"]


class ChartSeries(BaseModel):
    name: str
    labels: list[str]
    values: list[float | None]


class ReportChart(BaseModel):
    title: str
    axis_label: str
    unit: str
    mode: Literal["line", "bar"] = "line"
    series: list[ChartSeries]


class ReportSummary(BaseModel):
    id: str
    title: str
    created_at: datetime
    methodology_version: str
    snapshot_id: str
    provider: str
    parameters: ReportRequest


class Report(ReportSummary):
    summary: str
    metrics: list[Metric]
    chart: ReportChart | None
