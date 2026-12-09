"""Xetra session and canonical daily-bar validation."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

import exchange_calendars as xcals
import numpy as np
import pandas as pd
import pandera.pandas as pa


class DataQualityError(ValueError):
    """Critical data gate that prevents snapshot publication."""


@dataclass(frozen=True)
class QualityReport:
    missing_sessions: tuple[date, ...]


_CALENDAR = xcals.get_calendar("XETR")
_PRICE = pa.Column(float, checks=[pa.Check.gt(0), pa.Check(lambda s: np.isfinite(s).all())],
                   nullable=False, coerce=True)
_SCHEMA = pa.DataFrameSchema({
    "symbol": pa.Column(str, nullable=False),
    "trading_date": pa.Column(object, nullable=False),
    "open": _PRICE,
    "high": _PRICE,
    "low": _PRICE,
    "close": _PRICE,
    "adjusted_close": _PRICE,
    "volume": pa.Column(
        float, checks=[pa.Check.ge(0), pa.Check(lambda s: np.isfinite(s).all())],
        nullable=False, coerce=True,
    ),
}, strict=False)


def expected_sessions(start: date, end: date) -> pd.DatetimeIndex:
    """Xetra trading session labels in the inclusive date interval."""
    if start > end:
        raise ValueError("start must not follow end")
    return _CALENDAR.sessions_in_range(pd.Timestamp(start), pd.Timestamp(end))


def latest_completed_session(now_utc: datetime) -> date:
    """Most recent Xetra session whose scheduled close has passed."""
    if now_utc.tzinfo is None:
        raise ValueError("now_utc must be timezone aware")
    now_utc = now_utc.astimezone(UTC)
    sessions = expected_sessions(now_utc.date() - timedelta(days=14), now_utc.date())
    completed = [session for session in sessions if _CALENDAR.session_close(session) <= now_utc]
    if not completed:
        raise ValueError("no completed session in calendar lookback")
    return completed[-1].date()


def validate_bars(bars: pd.DataFrame, sessions: pd.DatetimeIndex) -> QualityReport:
    """Reject critical defects; report absent sessions for gap-aware metrics."""
    if bars.empty:
        raise DataQualityError("no daily bars")
    try:
        valid = _SCHEMA.validate(bars)
    except (pa.errors.SchemaError, pa.errors.SchemaErrors) as exc:
        raise DataQualityError(f"daily bar schema failed: {exc}") from exc
    if not all(isinstance(value, date) and not isinstance(value, datetime)
               for value in valid["trading_date"]):
        raise DataQualityError("trading_date must be a date")
    if bool(valid.duplicated(["symbol", "trading_date"]).any()):
        raise DataQualityError("duplicate symbol and trading_date")
    if bool(((valid["low"] > valid["open"]) | (valid["low"] > valid["close"]) |
             (valid["high"] < valid["open"]) | (valid["high"] < valid["close"])).any()):
        raise DataQualityError("raw OHLC ordering failed")
    expected = set(sessions.date)
    actual = set(valid["trading_date"])
    outside = actual - expected
    if outside:
        raise DataQualityError(f"observation outside expected sessions: {sorted(outside)}")
    return QualityReport(tuple(sorted(expected - actual)))
