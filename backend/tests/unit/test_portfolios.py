import numpy as np
import pandas as pd
import pytest

from volatilityiq.analytics.portfolios import common_block, portfolio_metrics, risk_statistics


def test_common_block_does_not_bridge_a_missing_session():
    returns = pd.DataFrame({"A": [0.01, 0.02, 0.03, 0.04], "B": [0.02, np.nan, -0.02, 0.03]})
    assert common_block(returns).index.tolist() == [2, 3]


def test_portfolio_weights_and_volatility_contributions():
    returns = pd.DataFrame({"A": [-0.1, 0.025, 0.05, 0.1], "B": [0.02, 0.03, 0.07, -0.02]})
    weights = pd.Series({"A": 0.75, "B": 0.25})
    values, risk, contribution = portfolio_metrics(returns, weights)
    assert values.iloc[0] == pytest.approx(93)
    assert risk["drawdown"] == pytest.approx(-0.07)
    assert sum(contribution.values()) == pytest.approx(risk["volatility"])


def test_tail_risk_uses_exact_empirical_tail_mass_and_requires_a_sample():
    sample = pd.Series([-0.1, -0.04] + [0.01] * 28)
    assert risk_statistics(sample)["var_95"] == pytest.approx(0.04)
    assert risk_statistics(sample)["es_95"] == pytest.approx((0.1 + 0.5 * 0.04) / 1.5)
    assert risk_statistics(sample.iloc[:19])["es_95"] is None
