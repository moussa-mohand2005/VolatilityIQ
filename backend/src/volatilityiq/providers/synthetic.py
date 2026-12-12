"""Deterministic, explicitly fake bars for offline reviewer demonstrations."""

from datetime import date, timedelta

import numpy as np
import pandas as pd

from volatilityiq.quality.daily import expected_sessions


class SyntheticProvider:
    """Generated test observations; never present as real market data."""

    name = "synthetic_fixture"
    adjustment_method = "none (synthetic prices)"

    def fetch_raw(self, symbol: str, start: date, end: date) -> pd.DataFrame:
        if symbol not in ("ENR.DE", "S92.DE"):
            raise ValueError(f"unsupported synthetic symbol: {symbol}")
        if start >= end:
            raise ValueError("start must precede end")
        if start < date(2019, 1, 1):
            raise ValueError("synthetic history begins in 2019")
        # A fixed origin ensures the same date has the same value across refresh ranges.
        sessions = expected_sessions(date(2019, 1, 1), end - timedelta(days=1))
        index = np.arange(len(sessions), dtype=float)
        phase = 0.0 if symbol == "ENR.DE" else 2.1
        daily_return = 0.00035 + (0.008 + 0.004 * np.sin(index / 145 + phase)) * np.sin(
            index / 3.7 + phase
        )
        close = (100.0 if symbol == "ENR.DE" else 64.0) * np.exp(np.cumsum(daily_return))
        open_price = close * (1 + 0.0015 * np.sin(index / 2 + phase))
        frame = pd.DataFrame(
            {
                "Open": open_price,
                "High": np.maximum(open_price, close) * 1.008,
                "Low": np.minimum(open_price, close) * 0.992,
                "Close": close,
                "Adj Close": close,
                "Volume": (100_000 + 10_000 * np.sin(index / 11 + phase)).astype(int),
            },
            index=sessions,
        )
        return frame.loc[frame.index >= pd.Timestamp(start)]
