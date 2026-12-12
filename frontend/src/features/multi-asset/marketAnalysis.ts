import { apiUrl } from '../../api/url'

export const instruments = {
  'ENR.DE': 'Siemens Energy',
  'S92.DE': 'SMA Solar Technology',
  '^GDAXI': 'DAX',
  '^STOXX': 'STOXX Europe 600',
}

export type Symbol = keyof typeof instruments
export type Context = { start: string; end: string; snapshotId: string }
export type Sample = { effective_start: string | null; effective_end: string | null; sessions: number }
export type Risk = {
  return: number | null
  volatility: number | null
  drawdown: number | null
  sharpe: number | null
  var_95: number | null
  es_95: number | null
}
export type Matrix = Record<string, Record<string, number | null>>

export function availableAssets(indices: readonly string[], provider: string): Symbol[] {
  return [
    'ENR.DE',
    'S92.DE',
    ...(provider === 'synthetic_fixture'
      ? []
      : indices.filter((id) => id === '^GDAXI' || id === '^STOXX')),
  ] as Symbol[]
}

export async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl(url), init)
  if (!response.ok) throw new Error('Calcul indisponible')
  return (await response.json()) as T
}
