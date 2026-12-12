from datetime import UTC, date, datetime

import pandas as pd
import pytest

from volatilityiq.quality.daily import (
    DataQualityError,
    expected_sessions,
    latest_completed_session,
    validate_bars,
)


def bars(dates=(date(2026, 12, 7), date(2026, 12, 8))):
    return pd.DataFrame({
        "symbol": ["ENR.DE"] * len(dates), "trading_date": list(dates),
        "open": [100.0] * len(dates), "high": [110.0] * len(dates),
        "low": [90.0] * len(dates), "close": [105.0] * len(dates),
        "adjusted_close": [104.0] * len(dates), "volume": [100] * len(dates),
    })


def test_xetra_calendar_excludes_weekend():
    actual = expected_sessions(date(2026, 12, 4), date(2026, 12, 8))

    assert list(actual.date) == [date(2026, 12, 4), date(2026, 12, 7), date(2026, 12, 8)]


def test_current_session_is_not_complete_before_exchange_close():
    assert latest_completed_session(datetime(2026, 12, 9, 12, tzinfo=UTC)) == date(2026, 12, 8)
    assert latest_completed_session(datetime(2026, 12, 9, 18, tzinfo=UTC)) == date(2026, 12, 9)


def test_missing_exchange_session_is_reported():
    observed = bars((date(2026, 12, 7), date(2026, 12, 9)))

    report = validate_bars(observed, expected_sessions(date(2026, 12, 7), date(2026, 12, 9)))

    assert report.missing_sessions == (date(2026, 12, 8),)


@pytest.mark.parametrize("column,value", [
    ("adjusted_close", 0.0), ("close", float("nan")), ("high", 99.0),
    ("volume", -1), ("volume", float("inf")),
])
def test_critical_invalid_bar_is_rejected(column, value):
    observed = bars()
    if column == "volume":
        observed[column] = observed[column].astype(float)
    observed.loc[0, column] = value

    with pytest.raises(DataQualityError):
        validate_bars(observed, expected_sessions(date(2026, 12, 7), date(2026, 12, 8)))


def test_duplicate_date_is_rejected():
    observed = pd.concat([bars(), bars().iloc[[0]]], ignore_index=True)

    with pytest.raises(DataQualityError, match="duplicate"):
        validate_bars(observed, expected_sessions(date(2026, 12, 7), date(2026, 12, 8)))


def test_schema_diagnostics_distinguish_rule_failures_from_unique_rows():
    observed = bars()
    observed.loc[0, "adjusted_close"] = -5.0
    observed.loc[0, "volume"] = -1
    observed.loc[1, "close"] = float("nan")

    with pytest.raises(DataQualityError) as failure:
        validate_bars(observed, expected_sessions(date(2026, 12, 7), date(2026, 12, 8)))

    assert failure.value.rejected_positions == (0, 1)
    assert {(issue.column, issue.positions) for issue in failure.value.checks if issue.status == "failed"} >= {
        ("volume", (0,)), ("adjusted_close", (0,)), ("close", (1,)),
    }


def test_valid_report_measures_calendar_coverage():
    observed = bars((date(2026, 12, 7), date(2026, 12, 9)))
    report = validate_bars(observed, expected_sessions(date(2026, 12, 7), date(2026, 12, 9)))

    assert report.expected_sessions == 3
    assert report.observed_sessions == 2
    assert [(check.code, check.status) for check in report.checks] == [
        ("PANDERA_SCHEMA", "passed"), ("SESSION_DATE_TYPE", "passed"),
        ("DUPLICATE_KEY", "passed"), ("OHLC_ORDER", "passed"),
        ("OUTSIDE_CALENDAR", "passed"), ("MISSING_SESSIONS", "warning"),
    ]
