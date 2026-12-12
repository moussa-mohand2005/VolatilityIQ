import math

import pandas as pd
import pytest

from volatilityiq.analytics.advanced import ewma_volatility, range_volatilities


def test_range_estimators_require_a_full_window_and_match_closed_form_for_flat_closes():
    bars = pd.DataFrame({"open": [100.] * 3, "close": [100.] * 3,
                         "high": [110.] * 3, "low": [90., float("nan"), 90.]})
    assert range_volatilities(bars, 2)["parkinson"].isna().all()
    bars.loc[1, "low"] = 90.
    result = range_volatilities(bars, 2)
    assert result["parkinson"].iloc[-1] == pytest.approx(
        math.log(110 / 90) * math.sqrt(252 / (4 * math.log(2)))
    )
    assert result["garman_klass"].iloc[-1] == pytest.approx(math.log(110 / 90) * math.sqrt(126))


def test_ewma_restarts_its_seed_after_a_missing_session():
    result = ewma_volatility(pd.Series([0.1, 0.2, 0.3, None, 0.2, 0.2]), 2)
    assert result.iloc[1] == pytest.approx(math.sqrt(252 * 0.025))
    assert result.iloc[2] == pytest.approx(math.sqrt(252 * (0.94 * 0.025 + 0.06 * 0.09)))
    assert result.iloc[3:5].isna().all()
    assert result.iloc[5] == pytest.approx(0.2 * math.sqrt(252))
