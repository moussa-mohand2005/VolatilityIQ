# VolatilityIQ assessment implementation plan

## Source of truth
`VolatilityIQ_MASTER_PLAN.md`, the original French brief, and `docs/superpowers/specs/2026-12-09-volatilityiq-design.md`. Implement P0 before P1. Each code task uses red-green tests, then a full relevant suite.

## Tasks

1. **Foundation and financial contract.** Initialize a local Git repository, safe ignore rules, backend package and pinned dependency constraints. Implement tested log returns, valid rolling annualized volatility, reference quantiles, midrank percentile, and French interpretation. Evidence: numeric and edge-case unit tests, type/lint checks.
2. **Provider and quality.** Implement yfinance adapter with verified symbols and explicit adjustment semantics, date normalization, bounded retries, schema and exchange-session validation. Evidence: mocked integration tests plus opt-in real source smoke test with recorded metadata.
3. **Storage and publication.** Persist immutable bronze Parquet and canonical silver data, compute gold metrics, build versioned DuckDB snapshots and atomically publish a pointer. Retain previous good snapshot on failure. Evidence: pipeline and failure integration tests and CLI refresh/validate/status.
4. **Read-only API.** Implement versioned instrument, analytics and data-status endpoints; health and readiness; typed metadata and stable errors. Evidence: deterministic API tests for both symbols, invalid queries, missing data and OpenAPI.
5. **French dashboard.** Build React/TypeScript controls, contextual KPIs, volatility and price plots, historical distribution, interpretation, method and data warnings. Evidence: component tests, production build, accessible browser smoke test.
6. **Delivery.** Docker Compose and local startup, documentation, French handoff, source/data rights review and full verification matrix. Evidence: fresh install/run, real-data smoke and recorded test output. Optional P1 work only after all P0 gates pass.

## Review focus
Financial units, look-ahead prevention, missing-session policy, adjusted-price consistency, snapshot atomicity, stale-data handling, provider terms, and whether a reviewer can run the project from documented commands.
