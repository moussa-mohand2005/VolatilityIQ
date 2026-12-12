import type {
  AnalyticsResponse,
  DataStatus,
  Instrument,
  RegimeBoundaries,
  RegimeHistoryMode,
  RegimeMonitorResponse,
  VolatilityWindow,
} from '../domain/types'
import { apiUrl } from './url'

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(apiUrl(url))
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}

export function fetchStatus(): Promise<DataStatus> {
  return getJson('/api/v1/data/status')
}

export function fetchInstruments(): Promise<Instrument[]> {
  return getJson('/api/v1/instruments')
}

export function fetchAnalytics(
  symbol: string,
  start: string,
  window: VolatilityWindow,
  referenceYears: number,
  end?: string,
  detail = false,
  boundaries?: RegimeBoundaries,
  annualizationFactor = 252,
): Promise<AnalyticsResponse> {
  const params = new URLSearchParams({
    start,
    window: String(window),
    reference_years: String(referenceYears),
    annualization_factor: String(annualizationFactor),
  })
  if (end) params.set('end', end)
  if (detail) params.set('detail', 'true')
  boundaries?.forEach((value) => params.append('regime_boundary', String(value)))
  return getJson(`/api/v1/analytics/${encodeURIComponent(symbol)}?${params}`)
}

export function fetchRegimes(
  symbol: string,
  start: string,
  end: string,
  window: VolatilityWindow,
  referenceYears: number,
  percentileAlert: number,
  robustAlert: number,
  mode: RegimeHistoryMode,
  boundaries: RegimeBoundaries,
  annualizationFactor: number,
): Promise<RegimeMonitorResponse> {
  const params = new URLSearchParams({
    start,
    end,
    window: String(window),
    reference_years: String(referenceYears),
    annualization_factor: String(annualizationFactor),
    percentile_alert: String(percentileAlert),
    robust_z_alert: String(robustAlert),
    mode,
  })
  boundaries.forEach((value) => params.append('regime_boundary', String(value)))
  return getJson(`/api/v1/regimes/${encodeURIComponent(symbol)}?${params}`)
}
