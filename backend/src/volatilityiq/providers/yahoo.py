"""Normalize explicit raw and adjusted daily observations from yfinance."""

from collections.abc import Callable
from datetime import date
from typing import Any

import pandas as pd
from curl_cffi.requests.exceptions import ConnectionError as CurlConnectionError
from curl_cffi.requests.exceptions import Timeout as CurlTimeout
from yfinance.exceptions import YFRateLimitError

from volatilityiq.instruments import BENCHMARKS, EQUITIES

_FIELDS = ("Open", "High", "Low", "Close", "Adj Close", "Volume")
_OUTPUT = (
    "symbol", "trading_date", "open", "high", "low", "close", "adjusted_close", "volume"
)


class TransientSourceError(ConnectionError):
    """A temporary provider problem that may succeed on a bounded retry."""


class YahooProvider:
    """Daily historical adapter; provider access occurs only in the refresh job."""

    name = "yfinance"
    adjustment_method = "Yahoo adjusted close"
    benchmark_symbols = tuple(BENCHMARKS)

    def __init__(self, ticker_factory: Callable[[str], Any] | None = None):
        if ticker_factory is None:
            import yfinance as yf

            ticker_factory = yf.Ticker
        self._ticker_factory = ticker_factory

    def fetch(self, symbol: str, start: date, end: date) -> pd.DataFrame:
        """Fetch [start, end) as unadjusted OHLC and explicit adjusted close."""
        return normalize_bars(self.fetch_raw(symbol, start, end), symbol)

    def fetch_raw(self, symbol: str, start: date, end: date) -> pd.DataFrame:
        """Keep the source frame and field names for immutable bronze storage."""
        if symbol not in EQUITIES and symbol not in BENCHMARKS:
            raise ValueError(f"unsupported symbol: {symbol}")
        if start >= end:
            raise ValueError("start must precede end")
        ticker = self._ticker_factory(symbol)
        try:
            frame = ticker.history(
                start=start.isoformat(), end=end.isoformat(), interval="1d",
                auto_adjust=False, actions=False, timeout=10,
            )
        except (CurlConnectionError, CurlTimeout, YFRateLimitError) as exc:
            raise TransientSourceError(f"temporary market source failure for {symbol}") from exc
        if frame.empty:
            raise TransientSourceError(f"no market observations for {symbol} in requested period")
        return frame


def normalize_bars(frame: pd.DataFrame, symbol: str) -> pd.DataFrame:
    """Map yfinance daily bars to the canonical field names without changing prices."""
    if isinstance(frame.columns, pd.MultiIndex):
        if symbol not in frame.columns.get_level_values(-1):
            raise ValueError(f"symbol {symbol} missing from provider response")
        frame = frame.xs(symbol, level=-1, axis=1)
    missing = set(_FIELDS) - set(frame.columns)
    if missing:
        raise ValueError(f"provider response missing {', '.join(sorted(missing))}")
    if not isinstance(frame.index, pd.DatetimeIndex):
        raise TypeError("provider response must have a datetime index")
    data = frame.loc[:, _FIELDS].copy().reset_index(drop=True)
    data.columns = ["open", "high", "low", "close", "adjusted_close", "volume"]
    data.insert(0, "trading_date", frame.index.date)
    data.insert(0, "symbol", symbol)
    return data.loc[:, _OUTPUT]
