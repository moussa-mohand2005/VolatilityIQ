"""Gap-aware supplementary realized risk estimators."""

import math

import numpy as np
import pandas as pd


def range_volatilities(bars: pd.DataFrame, window: int) -> dict[str, pd.Series]:
    """Daily raw OHLC ratios are invariant to a uniform adjustment within a session."""
    high_low = np.log(bars["high"] / bars["low"])
    close_open = np.log(bars["close"] / bars["open"])
    parkinson = high_low.pow(2) / (4 * math.log(2))
    garman_klass = high_low.pow(2) / 2 - (2 * math.log(2) - 1) * close_open.pow(2)
    return {
        name: np.sqrt(var.clip(lower=0).rolling(window, min_periods=window).mean() * 252)
        for name, var in (("parkinson", parkinson), ("garman_klass", garman_klass))
    }


def ewma_volatility(returns: pd.Series, window: int, decay: float = 0.94) -> pd.Series:
    """Seed with the mean squared return over the first complete window after each gap."""
    seed = returns.pow(2).rolling(window, min_periods=window).mean()
    levels = []
    variance = None
    for value, initial in zip(returns, seed, strict=True):
        if pd.isna(value):
            variance = None
        elif variance is not None:
            variance = decay * variance + (1 - decay) * value**2
        elif pd.notna(initial):
            variance = initial
        levels.append(None if variance is None else math.sqrt(variance * 252))
    return pd.Series(levels, index=returns.index, dtype=float)
