from datetime import date

import pandas as pd
import pytest

from volatilityiq.providers.yahoo import YahooProvider, normalize_bars


def test_normalize_bars_keeps_raw_and_adjusted_closes_separate():
    frame = pd.DataFrame(
        {"Open": [101.0], "High": [103.0], "Low": [99.0], "Close": [102.0],
         "Adj Close": [51.0], "Volume": [1000]},
        index=pd.DatetimeIndex(["2026-01-05 00:00:00+01:00"]),
    )

    actual = normalize_bars(frame, "ENR.DE")

    assert actual.to_dict("records") == [{
        "symbol": "ENR.DE", "trading_date": date(2026, 1, 5),
        "open": 101.0, "high": 103.0, "low": 99.0,
        "close": 102.0, "adjusted_close": 51.0, "volume": 1000,
    }]


def test_normalize_bars_accepts_yfinance_multiindex_columns():
    columns = pd.MultiIndex.from_tuples(
        [("Open", "ENR.DE"), ("High", "ENR.DE"), ("Low", "ENR.DE"),
         ("Close", "ENR.DE"), ("Adj Close", "ENR.DE"), ("Volume", "ENR.DE")]
    )
    frame = pd.DataFrame([[1, 2, 0.5, 1.5, 1.4, 10]], columns=columns,
                         index=pd.DatetimeIndex(["2026-01-05"]))

    actual = normalize_bars(frame, "ENR.DE")

    assert actual.loc[0, "adjusted_close"] == 1.4


def test_normalize_bars_rejects_missing_adjusted_close():
    frame = pd.DataFrame({"Close": [12.0]}, index=pd.DatetimeIndex(["2026-01-05"]))

    with pytest.raises(ValueError, match="Adj Close"):
        normalize_bars(frame, "ENR.DE")


def test_provider_requests_unadjusted_daily_bars_with_adjusted_close():
    calls = []

    class Ticker:
        def history(self, **kwargs):
            calls.append(kwargs)
            return pd.DataFrame(
                {"Open": [10], "High": [11], "Low": [9], "Close": [10],
                 "Adj Close": [9.5], "Volume": [100]},
                index=pd.DatetimeIndex(["2026-01-05"]),
            )

    provider = YahooProvider(ticker_factory=lambda symbol: Ticker())
    actual = provider.fetch("ENR.DE", date(2026, 1, 5), date(2026, 1, 6))

    assert actual.loc[0, "adjusted_close"] == 9.5
    assert calls == [{
        "start": "2026-01-05", "end": "2026-01-06", "interval": "1d",
        "auto_adjust": False, "actions": False, "timeout": 10,
    }]


def test_provider_rejects_symbol_outside_verified_catalog():
    provider = YahooProvider(ticker_factory=lambda symbol: None)

    with pytest.raises(ValueError, match="unsupported symbol"):
        provider.fetch("AAPL", date(2026, 1, 5), date(2026, 1, 6))


def test_provider_can_preserve_source_frame_before_normalization():
    source = pd.DataFrame(
        {"Open": [10], "High": [11], "Low": [9], "Close": [10],
         "Adj Close": [9.5], "Volume": [100]},
        index=pd.DatetimeIndex(["2026-01-05"]),
    )

    class Ticker:
        def history(self, **kwargs):
            return source

    raw = YahooProvider(ticker_factory=lambda symbol: Ticker()).fetch_raw(
        "ENR.DE", date(2026, 1, 5), date(2026, 1, 6)
    )

    assert raw is source
    assert "Adj Close" in raw.columns
