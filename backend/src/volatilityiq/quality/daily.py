"""Xetra session and canonical daily-bar validation."""

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Literal

import exchange_calendars as xcals
import numpy as np
import pandas as pd
import pandera.pandas as pa


@dataclass(frozen=True)
class QualityCheck:
    code: str
    status: Literal["passed", "warning", "failed"]
    column: str | None = None
    positions: tuple[int, ...] | None = None


class DataQualityError(ValueError):
    """Critical data gate with row positions when they can be attributed safely."""

    def __init__(self, message: str, checks: tuple[QualityCheck, ...]):
        super().__init__(message)
        self.checks = checks

    @property
    def rejected_positions(self) -> tuple[int, ...] | None:
        failed = [check for check in self.checks if check.status == "failed"]
        if any(check.positions is None for check in failed):
            return None
        return tuple(sorted({index for check in failed for index in check.positions or ()}))


@dataclass(frozen=True)
class QualityReport:
    missing_sessions: tuple[date, ...]
    expected_sessions: int
    observed_sessions: int
    checks: tuple[QualityCheck, ...]


_CALENDAR = xcals.get_calendar("XETR")
_FINITE = pa.Check(lambda series: np.isfinite(series), name="finite")
_PRICE = pa.Column(float, checks=[pa.Check(lambda series: series > 0, name="positive"), _FINITE],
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
        float, checks=[pa.Check(lambda series: series >= 0, name="nonnegative"), _FINITE],
        nullable=False, coerce=True,
    ),
}, strict=False)

_SCHEMA_CODES = {
    "positive": "PANDERA_POSITIVE",
    "nonnegative": "PANDERA_NONNEGATIVE",
    "finite": "PANDERA_FINITE",
    "not_nullable": "PANDERA_NULL",
    "column_in_dataframe": "PANDERA_MISSING_COLUMN",
}


def _schema_failures(failure_cases: pd.DataFrame, size: int) -> tuple[QualityCheck, ...]:
    issues = []
    for (column, check), rows in failure_cases.groupby(["column", "check"], dropna=False):
        positions = None
        if rows["index"].notna().all():
            positions = tuple(sorted({int(index) for index in rows["index"] if 0 <= int(index) < size}))
        field = str(column) if str(column) in _SCHEMA.columns else None
        code = _SCHEMA_CODES.get(str(check), "PANDERA_SCHEMA")
        issues.append(QualityCheck(code, "failed", field, positions))
    return tuple(issues) or (QualityCheck("PANDERA_SCHEMA", "failed"),)


def _row_check(code: str, invalid: pd.Series, column: str | None = None) -> QualityCheck:
    positions = tuple(np.flatnonzero(invalid).tolist())
    return QualityCheck(code, "failed" if positions else "passed", column, positions)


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


def scheduled_refresh_slots(now: datetime, delay_minutes: int) -> tuple[date, datetime]:
    """Return the latest due label and next refresh time using actual Xetra closing times."""
    if now.tzinfo is None or delay_minutes < 0:
        raise ValueError("a timezone-aware time and nonnegative delay are required")
    now = now.astimezone(UTC)
    sessions = expected_sessions(now.date() - timedelta(days=14), now.date() + timedelta(days=14))
    due = [(session.date(), _CALENDAR.session_close(session).to_pydatetime()
            + timedelta(minutes=delay_minutes)) for session in sessions]
    latest = next(day for day, when in reversed(due) if when <= now)
    following = next(when for _, when in due if when > now)
    return latest, following


def validate_bars(bars: pd.DataFrame, sessions: pd.DatetimeIndex) -> QualityReport:
    """Reject critical defects; report absent sessions for gap-aware metrics."""
    if bars.empty:
        raise DataQualityError("no daily bars", (QualityCheck("EMPTY_BARS", "failed", positions=()),))
    try:
        valid = _SCHEMA.validate(bars.reset_index(drop=True), lazy=True)
    except pa.errors.SchemaErrors as exc:
        raise DataQualityError("daily bar schema failed", _schema_failures(exc.failure_cases, len(bars))) from exc
    checks = [QualityCheck("PANDERA_SCHEMA", "passed")]
    valid_dates = valid["trading_date"].map(
        lambda value: isinstance(value, date) and not isinstance(value, datetime)
    )
    checks.append(_row_check("SESSION_DATE_TYPE", ~valid_dates, "trading_date"))
    if not valid_dates.all():
        raise DataQualityError("trading_date must be a date", tuple(checks))
    checks.append(_row_check("DUPLICATE_KEY", valid.duplicated(["symbol", "trading_date"], keep=False)))
    checks.append(_row_check("OHLC_ORDER", (valid["low"] > valid["open"]) |
                             (valid["low"] > valid["close"]) | (valid["high"] < valid["open"]) |
                             (valid["high"] < valid["close"])))
    expected = set(sessions.date)
    actual = set(valid["trading_date"])
    checks.append(_row_check("OUTSIDE_CALENDAR", ~valid["trading_date"].isin(expected), "trading_date"))
    failure_messages = {"DUPLICATE_KEY": "duplicate symbol and trading_date",
                        "OHLC_ORDER": "raw OHLC ordering failed",
                        "OUTSIDE_CALENDAR": "observation outside expected sessions"}
    messages = [failure_messages[check.code] for check in checks if check.status == "failed"]
    if messages:
        raise DataQualityError("; ".join(messages), tuple(checks))
    missing = tuple(sorted(expected - actual))
    checks.append(QualityCheck("MISSING_SESSIONS", "warning" if missing else "passed", "trading_date"))
    return QualityReport(missing, len(expected), len(actual), tuple(checks))
