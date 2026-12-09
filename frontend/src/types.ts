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
}

export interface Point {
  date: string
  value: number | null
}

export interface AnalyticsResponse {
  symbol: string
  metadata: {
    snapshot_id: string
    as_of: string
    provider: string
    currency: string
    adjustment_method: string
    window_sessions: 20 | 60 | 120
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
  }
  price_series: Point[]
  volatility_series: Point[]
  reference_distribution: number[]
}
