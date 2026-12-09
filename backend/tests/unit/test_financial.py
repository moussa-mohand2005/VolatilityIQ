from datetime import date
from math import isclose, log, sqrt

import pandas as pd
import pytest

from volatilityiq.analytics.financial import log_returns, rolling_volatility, summarize_reference


def test_log_returns_do_not_bridge_a_missing_exchange_session():
    sessions = pd.DatetimeIndex(["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"])
    prices = pd.Series([100.0, 110.0, 121.0], index=sessions[[0, 1, 3]])

    actual = log_returns(prices, sessions)

    assert isclose(actual.loc["2026-01-06"], log(1.1))
    assert pd.isna(actual.loc["2026-01-07"])
    assert pd.isna(actual.loc["2026-01-08"])


def test_rolling_volatility_uses_sample_std_and_252_sessions():
    sessions = pd.DatetimeIndex(["2026-01-05", "2026-01-06", "2026-01-07"])
    prices = pd.Series([100.0, 110.0, 99.0], index=sessions)

    actual = rolling_volatility(prices, sessions, window=2)

    expected = abs(log(1.1) - log(0.9)) / sqrt(2) * sqrt(252)
    assert pd.isna(actual.iloc[1])
    assert isclose(actual.iloc[2], expected, rel_tol=1e-12)


def test_reference_excludes_current_and_uses_midrank_for_ties():
    volatility = pd.Series(
        [0.1, 0.2, 0.2, 0.4],
        index=pd.DatetimeIndex(["2025-01-02", "2025-01-03", "2025-01-06", "2025-01-07"]),
    )

    actual = summarize_reference(volatility, date(2025, 1, 7), years=3, min_count=3)

    assert actual.current == 0.4
    assert actual.median == 0.2
    assert actual.percentile == 100.0
    assert actual.count == 3
    assert actual.reference_end == date(2025, 1, 6)


def test_reference_with_insufficient_sample_has_no_comparison():
    volatility = pd.Series(
        [0.1, 0.2], index=pd.DatetimeIndex(["2025-01-02", "2025-01-03"])
    )

    actual = summarize_reference(volatility, date(2025, 1, 3), years=3, min_count=2)

    assert actual.current == 0.2
    assert actual.median is None
    assert actual.percentile is None
    assert actual.reason == "insufficient_reference"


def test_reference_quantiles_and_regime_use_prior_values_only():
    volatility = pd.Series(
        [0.1, 0.2, 0.3, 0.4],
        index=pd.DatetimeIndex(["2025-01-02", "2025-01-03", "2025-01-06", "2025-01-07"]),
    )

    actual = summarize_reference(volatility, date(2025, 1, 7), years=3, min_count=3)

    assert actual.quantiles == pytest.approx(
        {"q10": 0.12, "q25": 0.15, "q50": 0.2, "q75": 0.25, "q90": 0.28}
    )
    assert actual.regime == "exceptional"
