export interface Instrument {
  symbol: string
  name: string
  currency: string
}

export interface DataStatus {
  snapshot_id: string
  as_of: string
  retrieved_at: string
  provider: string
  row_count: number
  missing_sessions: Record<string, string[]>
  stale: boolean
  available_symbols?: string[]
}

export interface Point {
  date: string
  value: number | null
}

export type RegimePoint = {
  date: string
  volatility: number | null
  percentile: number | null
  z_score: number | null
  robust_z: number | null
  regime: string | null
  reference_count: number
  reference_start: string | null
  reference_end: string | null
  source_snapshot_id: string | null
  source_retrieved_at: string | null
}

export type RegimeHistoryMode = 'as_known' | 'reconstructed'
export type RegimeBoundaries = [number, number, number, number]
export const DEFAULT_REGIME_BOUNDARIES: RegimeBoundaries = [10, 25, 75, 90]
export const DEFAULT_ALERT_LIMITS = { percentile: 90, robust: 3.5 }

export type RegimeMonitorResponse = {
  snapshot_id: string
  provider: string
  source_vintage_retrieved_at: string
  mode: RegimeHistoryMode
  analysis_end: string
  current: RegimePoint | null
  timeline: RegimePoint[]
  classified_sessions: number
  classification_min_observations: number
  distribution: Record<string, number>
  transitions: {
    date: string
    previous: string
    current: string
    previous_sessions: number
    volatility: number
  }[]
  alerts: {
    date: string
    kind: 'regime_change' | 'high_percentile' | 'robust_anomaly'
    regime: string
    value: number
    threshold: number | null
  }[]
  stress_periods: { start: string; end: string; sessions: number; peak_volatility: number }[]
}

export const WINDOWS = [20, 30, 60, 90, 120, 252] as const
export type VolatilityWindow = (typeof WINDOWS)[number]

export interface RiskDetails {
  estimators: Record<string, Point[]>
  cone: {
    window: number
    current: number | null
    as_of: string | null
    quantiles: Record<string, number> | null
    minimum: number | null
    maximum: number | null
  }[]
  return_statistics: Record<string, number | null>
}

export interface AnalyticsResponse {
  symbol: string
  metadata: {
    snapshot_id: string
    as_of: string
    volatility_date?: string | null
    last_price_date?: string | null
    provider: string
    currency: string
    adjustment_method: string
    window_sessions: VolatilityWindow
    annualization_factor: number
    volatility_unit: string
    reference_start: string | null
    reference_end: string | null
    reference_count: number
    metric_version: string
    warnings: string[]
  }
  summary: {
    current: number | null
    median: number | null
    percentile: number | null
    difference_percentage_points: number | null
    regime: string | null
    reason: string | null
    quantiles: Record<string, number> | null
    interpretation_fr: string
    mean?: number | null
    difference_vs_mean_pp?: number | null
  }
  price_series: Point[]
  volatility_series: Point[]
  reference_distribution: number[]
  return_series?: Point[]
  benchmarks?: { symbol: string; name: string; volatility: number | null }[]
  details?: RiskDetails | null
}
