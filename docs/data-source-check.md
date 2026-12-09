# Market source check — 9 December 2026

An opt-in local `yfinance` 1.8.0 smoke query used `Ticker.history(period="1mo", interval="1d", auto_adjust=False, actions=False)` and `Ticker.get_history_metadata()`. No retrieved rows are committed.

| Symbol | Rows | First session | Last session returned | Currency | Exchange code | Time zone | Adjusted close |
|---|---:|---|---|---|---|---|---|
| `ENR.DE` | 23 | 2026-11-09 | 2026-12-09 | EUR | GER | Europe/Berlin | Present |
| `S92.DE` | 23 | 2026-11-09 | 2026-12-09 | EUR | GER | Europe/Berlin | Present |

The last date may be an incomplete session. The pipeline must use only completed exchange sessions when publishing a current result. A one-month probe confirms availability and field shape, not sufficient historical coverage, adjustment accuracy, or an exchange calendar. Those checks remain open.

A second direct adapter query for `[2021-11-01, 2026-12-09)` returned 1,302 rows for each symbol, through 2026-12-08. Both had zero null adjusted closes and zero duplicate dates in that response. This supports a five-year display and three-year reference, subject to full quality and session checks.

The first full local pipeline refresh published snapshot `3440013df3e34c02b7d79009e8db1609` at 2026-12-09 09:30 UTC. It contained 2,604 total silver/gold rows, no missing Xetra sessions for either asset, 1,282 valid 20-session volatility observations and 1,182 valid 120-session observations per asset. The real market files are in the gitignored `data/` directory and are not distributed with the source.

[Yahoo's exchange list](https://help.yahoo.com/kb/SLN2310.html) maps the `.DE` suffix to Deutsche Börse XETRA. The market-session validator will therefore use the `XETR` calendar, while keeping Yahoo's returned `GER` exchange code as source metadata.

`Ticker.history` defaults to `auto_adjust=True` in the [yfinance API reference](https://ranaroussi.github.io/yfinance/reference/yfinance.price_history.html); setting it to `False` preserves a separate `Adj Close` column. Its `raise_errors` parameter is deprecated in version 1.8.0, so the adapter treats an empty frame as a failure.

The [yfinance project](https://github.com/ranaroussi/yfinance) describes access as intended for personal use and directs users to Yahoo's terms for data rights. No permission to redistribute prices or host a public market-data display has been established. Keep raw data local and out of Git until that is resolved.
