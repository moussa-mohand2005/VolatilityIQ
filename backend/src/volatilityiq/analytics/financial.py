"""Point-in-time realized volatility from adjusted daily closes.

Volatility is a decimal fraction. The caller supplies the expected exchange
sessions so missing observations create gaps rather than bridged returns.
"""

from dataclasses import dataclass
from datetime import date

import numpy as np
import pandas as pd

WINDOWS = (20, 30, 60, 90, 120, 252)
DEFAULT_ANNUALIZATION = 252


@dataclass(frozen=True)
class ReferenceSummary:
    current: float | None
    current_date: date | None
    median: float | None
    percentile: float | None
    count: int
    reference_start: date | None
    reference_end: date | None
    quantiles: dict[str, float] | None
    regime: str | None
    reason: str | None


def _session_prices(prices: pd.Series, expected_sessions: pd.DatetimeIndex) -> pd.Series:
    if not expected_sessions.is_monotonic_increasing or not expected_sessions.is_unique:
        raise ValueError("expected_sessions must be sorted and unique")
    if not prices.index.is_unique:
        raise ValueError("price dates must be unique")
    aligned = prices.astype(float).reindex(expected_sessions)
    if bool((aligned.dropna() <= 0).any()) or not bool(np.isfinite(aligned.dropna()).all()):
        raise ValueError("adjusted prices must be positive and finite")
    return aligned


def log_returns(prices: pd.Series, expected_sessions: pd.DatetimeIndex) -> pd.Series:
    """Daily log returns; a missing session invalidates both adjacent returns."""
    aligned = _session_prices(prices, expected_sessions)
    return np.log(aligned / aligned.shift(1)).rename("log_return")


def rolling_volatility(
    prices: pd.Series, expected_sessions: pd.DatetimeIndex, window: int = 20
) -> pd.Series:
    """Sample standard deviation of exactly `window` valid returns times sqrt(252)."""
    if window < 2:
        raise ValueError("window must be at least 2 sessions")
    returns = log_returns(prices, expected_sessions)
    return (returns.rolling(window=window, min_periods=window).std(ddof=1) * np.sqrt(DEFAULT_ANNUALIZATION)).rename(
        "realized_volatility"
    )


RegimeBoundaries = tuple[float, float, float, float]
DEFAULT_REGIME_BOUNDARIES: RegimeBoundaries = (10, 25, 75, 90)


def validate_regime_boundaries(values: list[float] | RegimeBoundaries) -> RegimeBoundaries:
    if len(values) != 4:
        raise ValueError("four regime boundaries are required")
    low, typical, elevated, exceptional = values
    if not 0 < low < typical < elevated < exceptional < 100:
        raise ValueError("regime boundaries must increase strictly between 0 and 100")
    return low, typical, elevated, exceptional


def classify_percentile(percentile: float, boundaries: RegimeBoundaries = DEFAULT_REGIME_BOUNDARIES) -> str:
    low, typical, elevated, exceptional = boundaries
    if percentile < low:
        return "very_low"
    if percentile < typical:
        return "low"
    if percentile < elevated:
        return "typical"
    if percentile < exceptional:
        return "elevated"
    return "exceptional"


def summarize_reference(
    volatility: pd.Series, as_of: date, years: int = 3, min_count: int = 252,
    *, boundaries: RegimeBoundaries = DEFAULT_REGIME_BOUNDARIES,
) -> ReferenceSummary:
    """Compare the latest valid value to prior values in a fixed calendar period."""
    if years < 1 or min_count < 1:
        raise ValueError("years and min_count must be positive")
    if not isinstance(volatility.index, pd.DatetimeIndex) or not volatility.index.is_unique:
        raise ValueError("volatility must have unique date index")
    eligible = volatility.sort_index().loc[: pd.Timestamp(as_of)].dropna()
    if eligible.empty:
        return ReferenceSummary(None, None, None, None, 0, None, None, None, None, "no_current")
    current_date = eligible.index[-1]
    current = float(eligible.iloc[-1])
    start = current_date - pd.DateOffset(years=years)
    reference = eligible.loc[(eligible.index >= start) & (eligible.index < current_date)]
    count = len(reference)
    reference_start = reference.index[0].date() if count else None
    reference_end = reference.index[-1].date() if count else None
    if count < min_count:
        return ReferenceSummary(
            current, current_date.date(), None, None, count,
            reference_start, reference_end, None, None, "insufficient_reference"
        )
    below = int((reference < current).sum())
    equal = int((reference == current).sum())
    percentile = 100 * (below + 0.5 * equal) / count
    quantiles = {
        f"q{round(q * 100)}": float(reference.quantile(q, interpolation="linear"))
        for q in (0.10, 0.25, 0.50, 0.75, 0.90)
    }
    return ReferenceSummary(
        current, current_date.date(), quantiles["q50"], percentile, count,
        reference_start, reference_end, quantiles, classify_percentile(percentile, boundaries), None
    )
