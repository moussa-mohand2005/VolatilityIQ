export function formatPercent(value: number | null): string {
  return value === null ? '—' : `${(value * 100).toFixed(1).replace('.', ',')} %`
}

export function formatPercentile(value: number | null): string {
  return value === null ? '—' : `${Math.round(value)}e`
}

export function formatPercentagePoints(value: number | null): string {
  if (value === null) return '—'
  const sign = value < 0 ? '−' : '+'
  return `${sign}${Math.abs(value).toFixed(1).replace('.', ',')} points`
}
