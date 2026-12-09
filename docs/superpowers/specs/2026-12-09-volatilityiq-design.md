# VolatilityIQ design

## Intent
Deliver a runnable, explainable volatility dashboard for a European equity manager. The two primary questions are the historical evolution of realized volatility and whether the latest value is unusual against the equity's own prior history. The original French assessment is the binding requirement; `VolatilityIQ_MASTER_PLAN.md` supplies the detailed implementation and acceptance criteria.

## Approach
Use a local, modular Python pipeline with validated daily adjusted prices and immutable published snapshots, a read-only FastAPI service, and a French React dashboard. This preserves one financial calculation implementation and separates data refresh from browsing. A single Streamlit app would be faster but would demonstrate less of the data engineering and API work requested by the project plan. A hosted service would add persistence and data rights problems without helping the core assessment. The local pipeline and dashboard are the chosen path.

## Data and calculations
Start with provider-verified `ENR.DE` and `S92.DE` daily observations. Preserve raw provider data, validate canonical prices, and publish only complete snapshots; failed refreshes retain the last good snapshot. Compute log returns from adjusted closes and sample standard deviation over 20/60/120 valid returns, annualized by square root of 252. Compare the latest volatility with a prior three-year reference that excludes the current observation, using midrank percentile. Incomplete windows and inadequate reference samples produce unavailable values with reasons. Display source, date and freshness.

## Interface
The French dashboard has an asset selector, analysis horizon, volatility window, four contextual KPIs, volatility time series, historical distribution, adjusted price series, interpretation, and methodology and data status sections. API responses carry exact units and metadata. The frontend only formats backend metrics.

## Boundaries
No trading recommendation, forecast, implied volatility, unlicensed redistribution, fabricated market data, or public data-refresh endpoint. Synthetic fixtures are isolated and labeled. The assessment attachment stays out of Git. Public hosting and P1/P2 research features follow only after P0 is verified.

## Verification
Test independent numeric examples, invalid and missing sessions, provider failures and snapshot fallback, API contracts, UI states, real provider access, and a clean launch. Document every command and observed result. Keep unresolved external restrictions explicit.
