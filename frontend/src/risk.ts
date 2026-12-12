import type { Point } from './types'

export function historicalZScore(current: number | null, reference: number[]): number | null {
  if (
    current === null ||
    reference.length < 2 ||
    reference.every((value) => value === reference[0])
  )
    return null
  const mean = reference.reduce((sum, value) => sum + value, 0) / reference.length
  const squaredDeviations = reference.reduce((sum, value) => sum + (value - mean) ** 2, 0)
  return (current - mean) / Math.sqrt(squaredDeviations / (reference.length - 1))
}

export function drawdowns(prices: Point[]): { series: Point[]; maximum: number | null } {
  let peak = 0
  let maximum: number | null = null
  const series = prices.map(({ date, value }) => {
    if (value === null || value <= 0) return { date, value: null }
    peak = Math.max(peak, value)
    const drawdown = value / peak - 1
    maximum = Math.min(maximum ?? 0, drawdown)
    return { date, value: drawdown }
  })
  return { series, maximum }
}

type DrawdownEpisode = { peak: string; trough: string; recovered: string | null; loss: number }

function calendarDays(start: string, end: string) {
  return (Date.parse(end) - Date.parse(start)) / 86_400_000
}

export function drawdownEpisodes(prices: Point[]) {
  let peak: Point | undefined
  let active: DrawdownEpisode | undefined
  const episodes: DrawdownEpisode[] = []
  for (const point of prices) {
    if (point.value === null || point.value <= 0) continue
    if (peak?.value == null || point.value >= peak.value) {
      if (active) {
        active.recovered = point.date
        episodes.push(active)
        active = undefined
      }
      peak = point
    } else {
      const loss = point.value / peak.value - 1
      if (!active || loss < active.loss)
        active = { peak: peak.date, trough: point.date, recovered: null, loss }
    }
  }
  if (active) episodes.push(active)
  return episodes
    .sort((left, right) => left.loss - right.loss)
    .map((episode) => ({
      ...episode,
      declineDays: calendarDays(episode.peak, episode.trough),
      recoveryDays: episode.recovered ? calendarDays(episode.trough, episode.recovered) : null,
    }))
}
