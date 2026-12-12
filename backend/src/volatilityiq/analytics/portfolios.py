"""Aligned historical comparisons and hypothetical daily-rebalanced portfolios."""

import math

import numpy as np
import pandas as pd

from volatilityiq.analytics.financial import DEFAULT_ANNUALIZATION


def common_block(returns: pd.DataFrame) -> pd.DataFrame:
    """Select the most recent contiguous complete block, without filling any gaps."""
    complete = returns.notna().all(axis=1).to_numpy()
    ends = np.flatnonzero(complete)
    if not len(ends):
        return returns.iloc[:0]
    end = ends[-1]
    preceding_gaps = np.flatnonzero(~complete[:end])
    start = preceding_gaps[-1] + 1 if len(preceding_gaps) else 0
    return returns.iloc[start:end + 1]


def equity_curve(returns: pd.Series) -> pd.Series:
    return 100 * (1 + returns).cumprod()


def drawdown(curve: pd.Series) -> pd.Series:
    return curve / curve.cummax().clip(lower=100) - 1


def risk_statistics(returns: pd.Series, annualization_factor: int = DEFAULT_ANNUALIZATION) -> dict:
    n = len(returns)
    output = dict.fromkeys(("return", "volatility", "drawdown", "sharpe", "var_95", "es_95"))
    if not n:
        return output
    curve = equity_curve(returns)
    output.update({"return": float(curve.iloc[-1] / 100 - 1), "drawdown": float(drawdown(curve).min())})
    if n > 1:
        scale = float(returns.std(ddof=1))
        output["volatility"] = math.sqrt(annualization_factor) * scale
        if scale > 0:
            output["sharpe"] = math.sqrt(annualization_factor) * float(returns.mean()) / scale
    if n >= 20:
        losses = -np.sort(returns.to_numpy())
        tail = n / 20
        k = math.ceil(tail)
        output["var_95"] = float(losses[k - 1])
        output["es_95"] = float((losses[:k - 1].sum() + (tail - k + 1) * losses[k - 1]) / tail)
    return output


def portfolio_metrics(
    returns: pd.DataFrame, weights: pd.Series, annualization_factor: int = DEFAULT_ANNUALIZATION,
) -> tuple[pd.Series, dict, dict]:
    weights = weights.reindex(returns.columns)
    combined = returns.mul(weights).sum(axis=1)
    risk = risk_statistics(combined, annualization_factor)
    volatility = risk["volatility"]
    contributions = dict.fromkeys(returns.columns)
    if volatility:
        annual_covariance = returns.cov() * annualization_factor
        contributions = (weights * annual_covariance.dot(weights) / volatility).to_dict()
    return equity_curve(combined), risk, contributions
