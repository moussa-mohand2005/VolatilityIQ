# VolatilityIQ — Project Master Plan & Engineering Checklist

> **Financial Risk Analytics Platform for European Equities**  
> Owner: Moussa MOHAND OMAR | Status: Planning | Version: 1.0  
> Assessment: Sanso Longchamp AM — Stage IT / Data Engineer (DE202701)  
> Submission deadline: Monday, 14 December 2026, 12:00 (Paris time)

This file is the single source of truth for the project. It defines the product, scope, architecture, financial methodology, development rules, acceptance criteria and delivery plan. It is intended for both the developer and any AI coding agent assisting with implementation. Check a task only after its acceptance criteria are satisfied and its evidence is recorded.

**Priorities:** `[P0]` required for assessment submission; `[P1]` professional differentiator to complete if P0 is stable; `[P2]` post-submission portfolio expansion. All checkboxes start unchecked because implementation has not been verified.

---

## 1. Context, objective and success criteria

### 1.1 Original assessment requirements

Sanso Longchamp AM's equity management team needs a simple web dashboard based on retrieved market data to analyze the volatility of a listed stock. The two questions it must answer quickly are:

1. How has the stock's volatility evolved over time?
2. Is its current volatility unusual relative to its own history?

Suggested stocks: Siemens Energy and SMA Solar Technology; another European stock is allowed. The company leaves the data source, analysis period, complementary metrics, charts and technology choices to the candidate. AI assistance is explicitly allowed, with an expectation that the candidate understands its use and limitations.

Required deliverables: a runnable application, source code and a clear explanation of the methodology. These are the actual assessment requirements. Everything else in this document is a proposed engineering or portfolio enhancement, not a company requirement.

### 1.2 Product vision

Build a compact, credible decision-support platform for equity portfolio managers. It must transform daily market observations into interpretable risk indicators using a reliable, reproducible data pipeline. It should feel like a focused institutional financial analytics product, not a generic student dashboard or an imitation of an entire financial terminal.

The same repository should serve as a portfolio project for a junior Data Engineer: it must demonstrate data ingestion, quality, modeling, analytical SQL, financial reasoning, API design, testing, documentation and delivery. It must not claim institutional-grade licensing, production readiness or functionality that has not been implemented.

### 1.3 Non-goals and boundaries

- No automated trades, price predictions, buy/sell recommendations or portfolio optimization for the assessment.
- No LLM/RAG chatbot, Spark, Kafka, Kubernetes, Redis or distributed microservices merely to add technologies to the CV.
- No real-time market feed: end-of-day observations are sufficient.
- No arbitrary performance promises or fabricated business impacts, metrics, screenshots or coverage results.
- No copying proprietary terminal interfaces, code, logos or market datasets without permission.

### 1.4 Definition of success

- [ ] [P0] A reviewer can launch and evaluate the application with minimal setup using documented commands.
- [ ] [P0] Both original business questions are answered clearly using real market data when the provider is available.
- [ ] [P0] Every displayed financial metric has a documented definition, units, calculation window and valid-data requirement.
- [ ] [P0] The app works predictably when data is missing, insufficient or stale; no silent fabricated values.
- [ ] [P0] The candidate can explain every core technical and financial decision during an interview.
- [ ] [P1] The repository provides convincing, measurable evidence of junior engineering competence beyond the minimum test.

---

## 2. Users and functional specification

### 2.1 Primary user

An equity portfolio manager or analyst who needs to identify changing volatility and contextualize the latest risk level without manually calculating financial statistics. The user is not expected to understand internal pipeline components.

### 2.2 Main workflow

Select an equity → inspect latest data and volatility → view historical evolution → compare current volatility with historical distribution → identify exceptional periods → inspect definitions and data provenance → optionally compare a benchmark or export results.

### 2.3 Feature checklist

| ID | Priority | Feature | Acceptance criterion |
|---|---|---|---|
| F01 | P0 | Equity selector | Siemens Energy (`ENR.DE`) and SMA Solar Technology (`S92.DE`) selectable after verifying provider symbols and exchange metadata. |
| F02 | P0 | Analysis window | Presets (1Y, 3Y, 5Y) and valid available dates; no fake history before listing. |
| F03 | P0 | KPI cards | Latest annualized realized volatility, historical median, percentile and comparison status; dates and window shown. |
| F04 | P0 | Price and volatility charts | Adjusted prices and rolling volatility displayed on a time axis, with correctly labeled units and selectable windows. |
| F05 | P0 | Historical context | Distribution/percentile and quantile bands make it evident whether the latest volatility is unusual. |
| F06 | P0 | Interpretation | Deterministic, factual text based on calculated metrics, not investment advice. |
| F07 | P0 | Data status | Provider, last observation date, ingestion timestamp, freshness and quality warnings shown. |
| F08 | P0 | Loading/error/empty states | Clear messages for unavailable data or insufficient sample; retry or supported fallback. |
| F09 | P0 | Methodology | Accessible explanations for return, volatility, annualization, reference period and percentile. |
| F10 | P1 | Benchmark comparison | Compare with a verified European equity benchmark (e.g. DAX for German equities); normalize prices and align trading dates. |
| F11 | P1 | Additional risk views | EWMA, drawdown and volatility cone, only if explained and tested. |
| F12 | P1 | Data observability | Internal quality/run status with last successful refresh, row counts and failures. |
| F13 | P1 | Export | Export selected derived metrics as CSV only if permitted by data terms; include dates and units. |
| F14 | P2 | Extended universe | Validated instrument catalog, watchlists and side-by-side comparison of multiple equities. |
| F15 | P2 | Advanced research | GARCH forecasts, alternative licensed providers, persistent cloud pipeline or larger market universe if justified. |

- [ ] [P0] F01–F09 implemented and verified with real and edge-case data.
- [ ] [P1] F10–F13 reviewed individually; implement only after P0 is stable.
- [ ] [P2] F14–F15 tracked separately; no unfinished UI controls exposed.

---

## 3. Technical architecture

### 3.1 Selected stack and rationale

| Layer | Technology | Reason | Priority |
|---|---|---|---|
| Language | Python 3.12 | Financial/data ecosystem; pin a tested compatible version | P0 |
| Provider | yfinance | Convenient historical daily data for the prototype; unofficial access, not institutional entitlement | P0 |
| Data handling | Pandas, NumPy | Small time series and vectorized calculations | P0 |
| Data quality | Pandera | Explicit schema and business validation | P0 |
| Storage | Parquet, PyArrow | Efficient typed local raw and clean datasets | P0 |
| Analytics database | DuckDB | SQL and local analytical queries without server overhead | P0 |
| Transformation | dbt-core + dbt-duckdb | SQL models, lineage and tests; portfolio differentiator | P1 |
| Reliability | Tenacity | Bounded retries for transient provider failures | P0 |
| Scheduling | CLI + scheduled runner (APScheduler optional) | Separate ingestion from API requests; one job owner | P1 |
| Statistics | NumPy/Pandas; SciPy if needed | Transparent realized volatility and percentiles | P0 |
| Research | Statsmodels, arch | Only for a justified later extension, not installed by default | P2 |
| API | FastAPI, Pydantic, Uvicorn | Typed REST contract and OpenAPI | P0 |
| Frontend | React, TypeScript, Vite | Maintainable interactive application | P0 |
| UI | Tailwind CSS, shadcn/ui, Lucide React | Consistent accessible design system | P0 |
| Charts | Plotly.js / react-plotly.js | Interactive time series and distributions | P0 |
| API state | TanStack Query | Caching, loading/error states and request management | P0 |
| Backend quality | Pytest, Ruff | Automated tests and lint/format | P0 |
| Frontend quality | ESLint, Prettier, Vitest | Linting, formatting and component/unit tests | P0 |
| E2E | Playwright | Repeatable browser smoke/flow tests | P1 |
| Delivery | Git, GitHub, Docker, Docker Compose | Reproducible builds and local execution | P0 |
| CI | GitHub Actions | Automated checks on commits and pull requests | P1 |
| Hosting | Container host with persistent storage; Vercel optional | Public demo only if data licensing and persistence are addressed | P1 |

Dependency rule: pin compatible versions in lockfiles. Verify installation and builds rather than inventing version numbers. Keep unused tools out of the dependency tree. `dbt` is valuable but must not delay a correct SQL implementation; use the same logical models if it is deferred.

### 3.2 Data and service flow

```mermaid
flowchart TD
    A[Market Data Provider] --> B[Ingestion CLI / scheduled job]
    B --> C[Bronze: raw Parquet + run metadata]
    C --> D[Validation and normalization]
    D --> E[Silver: canonical daily prices]
    E --> F[Gold: SQL models + Python financial engine]
    F --> G[Published analytical snapshot / DuckDB]
    G --> H[FastAPI read-only query service]
    H --> I[React risk analytics dashboard]
    B --> J[Quality checks and run logs]
    D --> J
    F --> J
    J --> H
```

### 3.3 Architectural decisions

- Modular monolith: separate Python modules for provider, pipeline, financial analytics, storage and API; no network boundary between modules unless necessary.
- One writer per data store. A standalone ingestion job publishes validated snapshots; API workers read published artifacts. Do not run multiple scheduler instances inside web workers or let dbt and the API write concurrently to a DuckDB file.
- For safe publication, build in staging, validate, then atomically switch a manifest/pointer to a versioned immutable snapshot. Readers must never observe partial results. Keep the previous good snapshot for fallback.
- Business logic lives in backend/SQL, never duplicated in React. Gold metrics are computed by a single documented implementation. Dynamic windows may be queried from canonical silver data through that same financial engine.
- Frontend receives typed API responses with explicit units. Avoid deriving new financial metrics from rounded values.
- Public demo is optional. DuckDB/Parquet storage requires a persistent volume or immutable snapshots in object storage. Cloud Run local filesystem alone is not a durable database. Any cloud hosting choice must document refresh and storage behavior.

- [ ] [P0] Architecture decision records (ADRs) describe stack choices, source limitations and storage strategy.
- [ ] [P0] Install, build and test with pinned dependencies.
- [ ] [P0] Pipeline and API separated; API does not fetch market history on each dashboard request.
- [ ] [P0] Atomic publication and previous-good-snapshot fallback verified.
- [ ] [P1] dbt lineage and scheduled job added if stable.

---

## 4. Data acquisition, modeling and quality

### 4.1 Instrument catalog and provider contract

Start with `ENR.DE` (Siemens Energy) and `S92.DE` (SMA Solar Technology), verifying ticker, currency, exchange, coverage and adjustment semantics against retrieved metadata. Add at most one benchmark after verifying the data source. Never infer instruments from arbitrary user-provided URLs.

Collect daily observations, preferably five years (or maximum available if shorter). Fetch extra warm-up trading observations before the displayed range. Use one canonical date per exchange trading session, store the exchange timezone separately and record ingestion timestamps in UTC.

Implement a small `MarketDataProvider` interface with methods for instrument metadata and date-bounded daily bars. yfinance is a prototype adapter; future providers can implement the same contract without rewriting downstream models.

Data licensing: verify provider terms before publishing or redistributing actual market data. yfinance is unofficial and does not grant data rights. Do not claim its use is authorized for institutional production. Do not commit or publicly expose provider data unless terms permit. Keep local cache gitignored; use deterministic synthetic fixtures in tests and a clearly labeled demo-only mode. A real-data reviewer run must be documented and attempted; a synthetic mode is not equivalent to the actual assessment. If provider rights or access block a real-data demo, disclose this and provide a compliant alternative or instructions for a licensed user-supplied dataset.

### 4.2 Data contract and tables

| Dataset | Grain / key | Main columns |
|---|---|---|
| `dim_instrument` | one row per instrument ID | symbol, name, exchange, currency, timezone, provider, active |
| `bronze_market_bars` | provider / symbol / date / ingestion run | raw OHLCV, raw adjusted close if provided, source fields, retrieved_at, run_id |
| `silver_daily_prices` | instrument_id + trading_date | open, high, low, close, adjusted_close, volume, currency, source, adjustment_method, retrieved_at |
| `gold_daily_risk` | instrument_id + trading_date + metric window/version | log_return, realized_vol, ewma_vol (optional), valid_obs, metric_version |
| `pipeline_runs` | run_id | started_at, completed_at, status, provider, counts, errors, snapshot_id |
| `data_quality_results` | run_id + check_id + optional instrument | severity, failed_count, status, details |

Raw fields must retain the provider semantics. Use adjusted closing prices for returns; explicitly request raw and adjusted fields when available (e.g. yfinance `auto_adjust=False`) rather than assuming `Adj Close` exists when auto adjustment is enabled. If only adjusted OHLC is provided, name and document it accordingly. Do not mix adjusted close with unadjusted OHLC in a single consistency check. Store money values with a documented numeric representation and currency; timestamps and dates must be typed, not ambiguous strings.

### 4.3 Ingestion and transformation

- [ ] [P0] Initial historical backfill with configurable date range and allowlisted symbols.
- [ ] [P0] Persist raw data and metadata locally; raw observations not overwritten in place.
- [ ] [P0] Normalize provider-specific column names, including possible multi-index output.
- [ ] [P0] Validate raw and canonical data with explicit schemas.
- [ ] [P0] Upsert/deduplicate canonical data by instrument and trading date with documented precedence.
- [ ] [P0] Handle provider timeout, throttling and empty responses with bounded retries, clear logging and no partial publication.
- [ ] [P0] Compute gold metrics and publish only after critical quality gates pass.
- [ ] [P0] Provide CLI commands for refresh/backfill, validation and status.
- [ ] [P1] Incremental refresh with configurable overlap and idempotent reprocessing; test repeated identical runs.
- [ ] [P1] Handle historical revisions and corporate actions by checking adjustment changes and triggering affected-history rebuilds/full refresh when needed. A short overlap alone is not sufficient for historical adjustment revisions.
- [ ] [P1] Scheduled refresh after market close with one owner, timezone-aware schedule and manual override.
- [ ] [P1] dbt models (`stg_market_bars`, `dim_instrument`, `fct_daily_prices`, `fct_daily_risk`) with source/model tests, docs and lineage; keep complex financial formulas in one authoritative implementation.

### 4.4 Quality gates

| Check | Severity | Expected behavior |
|---|---|---|
| Unique instrument/date key | Critical | Reject duplicates after normalization or resolve deterministically with audit trail |
| Required dates and adjusted closes | Critical | No null/invalid values used in returns; reject or quarantine affected observations |
| Positive price, finite numeric data | Critical | Invalid observation not published as valid |
| OHLC ordering | Critical when comparable fields exist | Low ≤ open/close ≤ high, same adjustment basis |
| Volume nonnegative | Warning/critical depending on provider contract | Null and zero distinguished; never fabricate volume |
| No future trading dates | Critical | Reject impossible dates |
| Expected exchange sessions | Warning/critical for affected calculation | Distinguish holidays/weekends from missing sessions; never silently interpolate prices |
| Extreme returns | Warning | Flag and investigate splits, adjustments and genuine market moves; do not automatically delete valid shocks |
| Freshness | Warning | Compare latest date to expected completed session; show stale status |
| Adequate sample | Metric-specific | Return null/unavailable with reason; no zero substitution |
| Snapshot consistency | Critical | All exposed rows and run metadata refer to the same published version |

- [ ] [P0] Critical checks prevent unsafe publication; warnings surfaced visibly.
- [ ] [P0] Missing trading sessions are detected using a verified exchange calendar or explicitly documented approximation. Do not count a multi-session gap as a normal daily return; invalidate affected windows or flag an explicitly documented policy.
- [ ] [P0] Test source failures and missing dates with fixtures; previous valid snapshot preserved.
- [ ] [P1] Track row counts, quality counts, latest dates, run duration and history of revisions.

---

## 5. Financial methodology — authoritative definitions

Use daily adjusted closing prices on valid trading sessions. The dashboard is descriptive risk analysis, not a trading signal. Volatility measures variability of returns, not direction or the probability of a loss.

### 5.1 Core metrics (P0)

| Metric | Formula / definition | Notes |
|---|---|---|
| Daily log return | `r_t = ln(P_t / P_(t-1))` | P is adjusted close; first return unavailable; no bridging invalid missing sessions |
| Realized volatility | `sigma_(t,w) = std(r_(t-w+1)...r_t, ddof=1) * sqrt(252)` | 20 trading sessions default; optional 60/120; require all w valid returns |
| Display volatility | `100 * sigma_(t,w)` | API decimal fractions, UI percentage; use explicit units |
| Historical median | `median(reference volatility observations)` | Same asset, same rolling window, same metric version |
| Historical quantiles | `Q10, Q25, Q50, Q75, Q90` | Document quantile interpolation (e.g. linear) |
| Historical percentile | `100 * (count(v < current) + 0.5 * count(v == current)) / N` | Midrank convention; 0–100; current observation excluded from reference |
| Difference to median | `100 * (current - median)` | Percentage points, not relative percent |
| Relative volatility | `current / median` | Optional; unavailable if median is zero |

Annualization uses 252 trading sessions as a conventional assumption, not calendar days. It is a scaling approximation and does not imply future volatility is guaranteed. Overlapping rolling windows are dependent; historical percentile is descriptive, not a statistical significance test.

### 5.2 Reference period and unusualness

Use a default three-year reference period ending strictly before the latest valid analysis observation, with at least 252 valid rolling-volatility observations (configurable and displayed). Reference period must be independent of chart zoom; show its exact dates and sample count. Load sufficient warm-up history before the reference and chart ranges. If the selected stock lacks sufficient history, show insufficient reference data rather than silently changing the sample threshold. A user may explicitly select a different reference period.

Current observation = last valid, completed trading session at or before the selected analysis end date. Do not use today if the session is incomplete. If the date is stale, say so. Every historical regime/anomaly marker at date `t` must use only prior observations if implemented as a point-in-time marker; a single end-date reference band may be plotted retrospectively only if labeled as such, not represented as a historical real-time signal.

Proposed regime labels (transparent, configurable thresholds; not financial standards):

- `Very low`: percentile < 10
- `Low`: 10 ≤ percentile < 25
- `Typical`: 25 ≤ percentile < 75
- `Elevated`: 75 ≤ percentile < 90
- `Exceptional`: percentile ≥ 90

Example interpretation template (numbers illustrative, never hardcode them in a real view): “The latest 20-session annualized volatility is 32.4%, versus a historical median of 24.8% (+7.6 percentage points), at the 87th percentile of its reference period. Volatility is elevated relative to its history.”

### 5.3 Complementary metrics (P1)

| Metric | Definition / use |
|---|---|
| EWMA volatility | `variance_t = lambda * variance_(t-1) + (1-lambda) * r_t^2`; default lambda 0.94, seed from first 20 valid returns (document mean/variance convention), annualize `sqrt(252 * variance_t)`; reset or invalidate after missing sessions according to documented policy. More weight on recent returns. |
| Drawdown | `P_t / running_max(P) - 1`; maximum drawdown is minimum value over the explicitly defined analysis range. Shows loss from peak, unlike volatility. |
| Volatility cone | For 10/20/60/120 sessions, plot reference quantiles and latest volatility for each window using consistent eligible dates and min samples; compare term horizons without forecasting. |
| Benchmark | Compare volatility separately and normalized adjusted prices (base 100 on first common valid session); align by intersection, label instrument/currency and dates; do not present price level comparison as performance. |
| Z-score | `(current - mean(reference)) / std(reference)` only if variance positive and enough observations. Optional; percentiles preferred because distributions may be skewed. |

No GARCH/forecasting in assessment P0. If later added, distinguish in-sample fitting and out-of-sample evaluation, avoid look-ahead and document assumptions, baseline and limitations.

### 5.4 Financial validation checklist

- [ ] [P0] Hand-calculated return and sample standard-deviation fixtures pass within explicit numerical tolerance.
- [ ] [P0] Constant positive prices → zero volatility after warm-up; insufficient returns → null, not zero.
- [ ] [P0] Known shock produces expected elevated rolling volatility; do not discard true market moves.
- [ ] [P0] Price scaling by a constant does not change log returns or volatility.
- [ ] [P0] Rolling windows contain exactly w valid returns and exclude future dates.
- [ ] [P0] Reference excludes current/future observations; percentile ties, extremes and empty reference tested.
- [ ] [P0] Changing display zoom alone does not silently change reference statistics.
- [ ] [P0] Split-adjustment fixture validates use of adjusted prices and prevents false split shocks.
- [ ] [P0] All NaN/Infinity serialized as null with reasons; percentage conversion only at display boundary.
- [ ] [P1] Independently verify a selected stock/date/window against a separate spreadsheet or independent calculation using identical adjusted data and parameters; record actual results, not assumed agreement.
- [ ] [P1] Optional EWMA/drawdown/cone/benchmark each has independent tests and clear definitions.

---

## 6. API specification

Version the API under `/api/v1`. FastAPI OpenAPI is the contract; keep request schemas and frontend types synchronized. The following endpoints are proposed, not already implemented.

| Endpoint | Purpose | Priority |
|---|---|---|
| `GET /health/live` | Process status | P0 |
| `GET /health/ready` | Published snapshot available and readable | P0 |
| `GET /api/v1/instruments` | Supported verified assets | P0 |
| `GET /api/v1/analytics/{symbol}` | Summary, price and volatility series, distribution, reference metadata | P0 |
| `GET /api/v1/data/status` | Source, snapshot, freshness, quality warnings | P0 |
| `GET /api/v1/analytics/{symbol}/cone` | Multi-window volatility cone | P1 |
| `GET /api/v1/analytics/{symbol}/benchmark` | Aligned comparative analytics | P1 |
| `GET /api/v1/analytics/{symbol}/export` | Permitted export with metadata | P1 |

Analytics query parameters: `start`, `end`, `window` (allowlist 20/60/120 initially), optional `reference_years`. Validate date order, limits, available instruments, required history and allowed parameter values. Respond consistently to invalid input, unknown assets, no valid data and stale snapshots. Use UTC timestamps and ISO dates; decimal fractions for volatility and returns; percentiles 0–100 explicitly. Response metadata includes `snapshot_id`, `as_of`, `provider`, `currency`, `adjustment_method`, `window_sessions`, `annualization_factor`, `reference_start`, `reference_end`, `reference_count`, `metric_version` and warnings. Never return invented values.

- [ ] [P0] Typed Pydantic schemas and JSON examples.
- [ ] [P0] Request validation, bounded date ranges and symbol allowlist.
- [ ] [P0] Standard errors with stable codes and human-readable detail; no traceback leaks.
- [ ] [P0] Read-only analytics endpoints; refresh is an authenticated operational CLI/job, not public mutation.
- [ ] [P0] API integration tests against deterministic snapshot, including invalid requests and no-data conditions.
- [ ] [P0] OpenAPI accessible in local setup; documented example `curl` calls.
- [ ] [P1] HTTP caching keyed by snapshot/parameters where useful, measured before optimization.

---

## 7. Frontend and visual specification

### 7.1 Layout

Use a desktop-first responsive institutional style inspired by financial workstations, with original design. Keep the business questions visible above the fold. Use French for user-facing labels by default (company context), consistent English names in code; optional English UI later.

```text
┌──────────────────────────────────────────────────────────────┐
│ VolatilityIQ    Analyse de risque       Source · Date · État │
├──────────────────────────────────────────────────────────────┤
│ Instrument | Période | Fenêtre de volatilité | Référence    │
├─────────────┬─────────────┬─────────────┬────────────────────┤
│ Vol. actuelle│ Médiane hist.│ Percentile  │ Régime de risque  │
├──────────────────────────────────┬───────────────────────────┤
│ Évolution de la volatilité       │ Distribution historique   │
│ Rolling line + median/quantiles  │ Current-value marker      │
├──────────────────────────────────┴───────────────────────────┤
│ Cours ajusté / performance      | Interprétation contextualisée│
├──────────────────────────────────────────────────────────────┤
│ Méthodologie · Qualité des données · Limites · Export (P1)    │
└──────────────────────────────────────────────────────────────┘
```

Primary chart: realized volatility with date axis, annualized percentage axis, median and historical quantile bands. Distribution: histogram or empirical CDF plus current-value marker and percentile. Price chart: adjusted prices and currency, synchronized range if feasible. Optional advanced views: drawdown, volatility cone and benchmark comparison in secondary tabs, not cluttering the primary view.

### 7.2 Design rules

- Use consistent spacing, typography, grid and semantic design tokens; restrained neutral palette, accessible contrast and colorblind-friendly highlights.
- Color alone must not communicate risk; use labels/icons. High volatility is not automatically bad and green/red must not imply buy/sell signals.
- No fake market ticker, gradients everywhere, animated trading decorations or meaningless KPI cards.
- Charts must have units, legends, sensible axes, tooltips and date context. Avoid misleading truncated ranges and dual-axis ambiguity.
- Every metric has an info tooltip or methodology section. Keep unavailable values as `—` with a reason, never `0%`.
- Display loading skeletons, error/retry states, stale-data notice and empty-state guidance.
- Use keyboard-accessible controls, visible focus, semantic HTML, appropriate ARIA and readable mobile layout; test actual breakpoints.
- Avoid exposing incomplete features; no dummy buttons, links or lorem ipsum.

- [ ] [P0] Responsive dashboard and instrument/date/window controls work end-to-end.
- [ ] [P0] Latest volatility, distribution and interpretation update together from one coherent API response.
- [ ] [P0] Methodology and data provenance accessible without reading source code.
- [ ] [P0] Loading, stale, insufficient and error states verified visually.
- [ ] [P0] Charts accurately display real backend values, including null gaps.
- [ ] [P0] Browser console free of unhandled errors on core flow; keyboard navigation works.
- [ ] [P1] Advanced tabs, benchmark, export and accessibility smoke tests completed where implemented.

---

## 8. Repository and development conventions

Proposed structure; keep it aligned with actual implementation and do not create empty boilerplate folders unnecessarily.

```text
volatilityiq/
├── README.md
├── MASTER_PLAN.md
├── LICENSE                         # code license only; not market data rights
├── .env.example
├── .gitignore
├── compose.yaml
├── Makefile
├── backend/
│   ├── pyproject.toml
│   ├── dependency-lockfile
│   ├── Dockerfile
│   ├── src/volatilityiq/
│   │   ├── config.py
│   │   ├── providers/
│   │   ├── ingestion/
│   │   ├── quality/
│   │   ├── storage/
│   │   ├── analytics/
│   │   ├── api/
│   │   └── cli.py
│   └── tests/{unit,integration,fixtures}/
├── transformations/               # dbt, only if implemented
│   ├── dbt_project.yml
│   ├── models/{staging,marts}/
│   └── tests/
├── frontend/
│   ├── package.json
│   ├── package-lock.json
│   ├── Dockerfile
│   ├── src/{api,components,features,pages,types}/
│   └── tests/
├── data/                           # gitignored except permitted fixtures
│   ├── bronze/
│   ├── silver/
│   ├── gold/
│   └── snapshots/
├── docs/
│   ├── architecture.md
│   ├── methodology.md
│   ├── data-contract.md
│   ├── decisions/
│   └── delivery.md
└── .github/workflows/ci.yml
```

### 8.1 Non-negotiable engineering rules (including AI agents)

1. Read this file and the actual repository before editing. Existing implementation and tests are evidence; a plan is not proof of completion.
2. Implement P0 before P1/P2. Work in small vertical slices and keep the application runnable. Do not introduce a new technology without a documented need and trade-off.
3. Never fabricate financial data, provider responses, results, test passes, benchmark timings, screenshots or business impact. Synthetic fixtures must be labeled and isolated.
4. Before coding an indicator, write its definition, units, reference sample, edge cases and tests. Do not silently change financial semantics.
5. Use typing, clear names, small functions and dependency injection at external boundaries. Prefer clarity over generic abstractions; remove unused code.
6. Keep the pipeline idempotent, data contracts explicit, raw data immutable and failures visible. Never silently drop, fill or modify genuine market observations.
7. Never hardcode secrets or commit private emails, assessment attachments, CVs, local data caches or personal credentials. Use environment variables and `.env.example` with placeholders. Do not publish the employer's exact assessment document without permission.
8. Parameterize SQL; validate input; restrict CORS to expected origins (or same-origin proxy); sanitize logs; no unrestricted public data-refresh endpoint.
9. Update documentation, tests and checklist in the same change as implemented functionality. Run relevant checks and record actual output; if not executed, say so.
10. Do not rewrite unrelated code, delete files, alter licensing, expose private data or push/deploy to external services without the owner's authorization.
11. Do not copy proprietary code or third-party dashboard designs. Respect library and dataset licenses. Verify dependencies and generated code for security and correctness.
12. When using an AI coding assistant, inspect diffs, validate financial assumptions, run tests and explain limitations. Record significant AI-assisted decisions in a concise engineering log if useful; the candidate owns the outcome.

### 8.2 Git and workflow checklist

- [ ] [P0] Initialize repository with appropriate visibility (private during assessment if necessary).
- [ ] [P0] Add `.gitignore`, safe configuration, dependency lockfiles and code license decision.
- [ ] [P0] Use meaningful commits (e.g. `feat(data): add validated daily-bar ingestion`).
- [ ] [P0] Keep commits focused; review diffs and avoid unrelated formatting churn.
- [ ] [P0] README commands verified in a fresh environment.
- [ ] [P1] CI checks on PR/push; merge only after core checks pass.
- [ ] [P1] Tag the exact assessment submission (`v1.0.0-assessment`) and preserve it before portfolio expansion.

---

## 9. Testing, security and operational reliability

### 9.1 Required tests

| Test level | What to verify | Priority |
|---|---|---|
| Unit | Financial formulas, windows, percentiles, validation, date logic | P0 |
| Pipeline integration | Provider mock → raw → clean → gold → published snapshot | P0 |
| Failure integration | Timeout, invalid rows, no new data, failed refresh and fallback | P0 |
| API | Contract, units, metadata, error behavior and parameter validation | P0 |
| Frontend | Controls, KPI formatting, nulls, loading/error display | P0 |
| Browser smoke | Start application, select each equity, change window, read results | P0 (manual or automated) |
| Browser automation | Playwright end-to-end flow with deterministic fixtures | P1 |
| External provider | Explicit opt-in smoke test with live data; never mandatory in CI | P0 (manual) |

- [ ] [P0] Unit tests pass using independent expected values, not values calculated with the function under test.
- [ ] [P0] Integration and contract tests pass without external network.
- [ ] [P0] Ruff, ESLint, TypeScript check and frontend production build pass.
- [ ] [P0] Real-data smoke test performed and source/date/limitations documented.
- [ ] [P0] Secret and sensitive file review complete; no assessment material inadvertently public.
- [ ] [P0] Missing credentials, provider failure, stale data and empty warehouse handled without crashing.
- [ ] [P1] CI produces test results and coverage report; set an honest target (e.g. 80% for core analytics/quality modules), report measured coverage rather than inventing a score.
- [ ] [P1] Measure actual refresh duration and API latency for a documented local workload; record hardware, sample size, command and results.

### 9.2 Observability

Use structured logs with run ID, instrument, date range, duration, row counts and status. Distinguish last attempt from last successful ingestion. A failed refresh must not overwrite good data; surface stale status instead. No infrastructure-heavy monitoring for a small prototype unless justified.

- [ ] [P0] Health endpoints and data status visible.
- [ ] [P0] Run logs explain failure cause and affected instrument without exposing credentials.
- [ ] [P1] Quality summary and run history available in a diagnostics view or CLI.

---

## 10. Delivery and reproducibility

### 10.1 Local operation

Provide a single documented startup command, preferably `docker compose up --build`, with an explicit initial-data step or bootstrap job that prepares data safely. A clean installation should support both a real provider mode and clearly labeled synthetic test/demo mode. Exact commands and behavior must match the code; proposed CLI examples below are not implemented yet:

```bash
cp .env.example .env
docker compose up --build
# Proposed operational commands (implement and verify before documenting):
# docker compose run --rm pipeline refresh
# docker compose run --rm pipeline validate
# docker compose run --rm pipeline status
```

- [ ] [P0] Docker Compose starts the backend/frontend and provides a deterministic initialization flow.
- [ ] [P0] Health checks, persistent local data volume and explicit ports are documented.
- [ ] [P0] Clear source-access instructions and supported mode documented; offline fixtures visibly labeled and not passed off as real observations.
- [ ] [P0] Fresh-clone run validated, preferably on a clean machine/container.
- [ ] [P0] Instructions for Python/Node development without Docker (if supported) verified.
- [ ] [P1] Public demo deployed only if market data rights, persistence, refresh behavior and cost are acceptable; otherwise deliver a local demo and video/screenshots.

### 10.2 Documentation requirements

README should include: business problem, screenshot of actual application, quick start, supported instruments, architecture, features, methodology summary, data provider restrictions, tests, known limitations and commands. Avoid marketing claims without evidence.

A concise French assessment handoff should explain:

- Why these instruments, this period and daily adjusted data were selected.
- How volatility is calculated and contextualized; reference design and limits.
- How data is ingested, validated, stored and refreshed.
- Why the stack is proportionate; trade-offs versus larger infrastructure.
- How to launch, inspect the code, reproduce results and interpret warnings.
- How AI assistance was used and verified if asked or disclosed as part of the methodology.

- [ ] [P0] README and financial methodology complete and aligned with actual code.
- [ ] [P0] Architecture and source/data contract documented.
- [ ] [P0] Short French delivery note includes actual limitations and reproducible commands.
- [ ] [P0] Repository access verified (private access granted to reviewers if required; no public sharing of employer materials).
- [ ] [P1] Record a 2–4 minute demo showing a real analysis, methodology, data freshness and engineering evidence; no simulated market data represented as real.
- [ ] [P1] Include real screenshots and verified CI/test evidence in portfolio README.

---

## 11. Execution roadmap — deadline-first

Schedule is a proposed plan from 8 December 2026, not a guarantee. Prioritize an early working vertical slice; stop adding features if financial correctness or reproducibility is at risk.

| Date | Target | Exit condition |
|---|---|---|
| 8 Dec evening | Lock requirements, formulas, repo, source smoke test | Core scope and provider limitations understood |
| 9 Dec | Ingestion, schema, DuckDB/Parquet, basic metrics | Real data pipeline + tests + versioned snapshot |
| 10 Dec | Financial engine and FastAPI | Correct reference logic, API tests and documented contract |
| 11 Dec | React dashboard | Both assessment questions answered from API |
| 12 Dec | Quality, integration, Docker; P1 only if stable | Fresh startup and end-to-end flow pass |
| 13 Dec | Freeze, documentation, review and submission preparation | Verified repo, French handoff, demo evidence |
| 14 Dec before 12:00 Paris | Emergency buffer / confirmed submission | Delivery sent before deadline; aim to submit on 13 Dec |

### Phase A — Discovery and foundation

- [ ] [P0] A1 Read the original brief and map each requirement to a feature and acceptance criterion.
- [ ] [P0] A2 Verify market source availability, symbols, adjustments, dates and terms.
- [ ] [P0] A3 Set up repository, ADRs, pinned toolchain and test fixtures.
- [ ] [P0] A4 Agree on core metrics, reference sample and UI information hierarchy.

### Phase B — Data and analytics

- [ ] [P0] B1 Implement provider adapter and real daily-bar backfill.
- [ ] [P0] B2 Implement bronze/silver/gold flow, quality gates and snapshot publication.
- [ ] [P0] B3 Implement core financial calculations and independent tests.
- [ ] [P0] B4 Validate two stocks, reference eligibility and source-failure fallback.
- [ ] [P1] B5 Implement incremental ingestion and dbt models/lineage where justified.

### Phase C — Product integration

- [ ] [P0] C1 Build typed API and data status endpoint.
- [ ] [P0] C2 Build dashboard controls, KPI cards, charts and interpretation.
- [ ] [P0] C3 Add methodology, warnings and edge-case states.
- [ ] [P0] C4 Run browser and API acceptance tests on both instruments.
- [ ] [P1] C5 Add optional financial views only if core product is stable.

### Phase D — Release

- [ ] [P0] D1 Verify Docker and fresh-clone startup.
- [ ] [P0] D2 Run financial, pipeline, API and frontend checks; record results.
- [ ] [P0] D3 Complete README, methodology and French assessment handoff.
- [ ] [P0] D4 Audit data rights, secret handling, access and actual deliverables.
- [ ] [P0] D5 Freeze stable release and send to `it@sanso-longchamp.com` before deadline; verify sent message.
- [ ] [P1] D6 Add CI, demo video and optional compliant hosted demo if ready before freeze.

---

## 12. Acceptance matrix and final release gate

All P0 rows must pass before the submission is considered ready. Evidence should be a real command result, test name, screenshot, commit, recorded observation or documented exception. Do not check based on intention.

| Gate | Verification | Evidence / status |
|---|---|---|
| Business question 1 | Select equity; explain how volatility evolved | Pending |
| Business question 2 | Explain current percentile against prior observations | Pending |
| Data correctness | Real adjusted observations, valid dates, explicit provider | Pending |
| Financial correctness | Independent tests for returns, annualization, percentile and window handling | Pending |
| Data quality | Critical checks block bad snapshots | Pending |
| Robustness | Simulated provider outage preserves last valid snapshot | Pending |
| Reproducibility | Reviewer can launch from clean checkout | Pending |
| Usability | No misleading or broken charts/controls; readable interface | Pending |
| Security and rights | No secrets, private content or unauthorized datasets published | Pending |
| Documentation | README and French handoff explain choices and limits | Pending |
| Source access | Reviewer can access submitted code | Pending |
| Deadline | Submission sent and verified | Pending |

**Release decision:** any unresolved blocker affecting the two assessment questions, data correctness or launch is a no-go for optional features. Fix or transparently document the issue; do not hide it. A smaller verified implementation is preferable to an incomplete impressive-looking one.

---

## 13. Portfolio version (after the assessment)

Keep the submitted tag immutable. Continue development on a new branch/release with separately prioritized work. Potential expansions: licensed provider adapter, persistent cloud ingestion with object storage, multi-asset universe, incremental dbt transformations, monitoring, benchmark comparisons, advanced models with backtests, and stronger load testing. Add only features with documented user value and testable acceptance criteria.

### CV entry — draft, not an assertion of completed work

**VolatilityIQ — Financial Risk Analytics Platform | Python, SQL, DuckDB, dbt, FastAPI, React, Docker**

- Designed a market-data pipeline with raw, validated and analytical layers, automated quality checks and reproducible snapshots.
- Implemented realized-volatility analytics, historical percentiles and risk-context visualizations for European equities.
- Developed a typed API and interactive dashboard; validated calculations and containerized the application with automated tests.

Only retain bullets and technologies that were actually implemented and verified. Add measured counts, latency, coverage or data volume only after benchmarking. Do not imply employment at Sanso Longchamp AM or use their brand as a client without authorization; this is an independent assessment/portfolio project.

- [ ] [P2] Remove confidential assessment-specific context from any public portfolio release.
- [ ] [P2] Publish permitted demo, architecture diagram, screenshots and verified technical evidence.
- [ ] [P2] Update CV bullets with actual technologies and measured results.
- [ ] [P2] Prepare a technical interview walkthrough: decisions, trade-offs, data quality, financial formulas, failure handling and next steps.

---

## 14. Project tracking log

Update this section at the end of each work session. Keep completed tasks checked in their original sections and record evidence here. Add blockers explicitly; don't mark a partial implementation complete.

| Date | Task IDs / section | Evidence (commit/test/command) | Result | Next action |
|---|---|---|---|---|
| 2026-12-08 | Planning | This master plan | Proposed scope; no implementation verified | A1–A4 |

### Current open decisions

- [ ] Verify real provider access and applicable usage terms; choose compliant fallback if needed.
- [ ] Confirm symbol metadata, adjustment semantics and exchange-session calendar.
- [ ] Confirm whether dbt and public deployment fit the deadline; defer if they threaten P0.
- [ ] Verify the exact recipient and delivery instructions against the original email before submission.

**Operating principle:** business usefulness first, financial correctness second to none, engineering quality demonstrable, complexity justified. Every completed task must make the project more reliable, understandable or useful to its intended user.
