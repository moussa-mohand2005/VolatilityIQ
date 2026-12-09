import type { AnalyticsResponse, DataStatus, Instrument } from './types'

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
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
  window: 20 | 60 | 120,
  referenceYears: number,
): Promise<AnalyticsResponse> {
  const params = new URLSearchParams({
    start,
    window: String(window),
    reference_years: String(referenceYears),
  })
  return getJson(`/api/v1/analytics/${encodeURIComponent(symbol)}?${params}`)
}
