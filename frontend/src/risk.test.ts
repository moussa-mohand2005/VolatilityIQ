import { expect, it } from 'vitest'
import { drawdownEpisodes, drawdowns, historicalZScore } from './risk'

it('measures the standardized gap against the historical sample', () => {
  expect(historicalZScore(0.5, [0.1, 0.2, 0.3])).toBeCloseTo(3)
  expect(historicalZScore(0.5, [0.2, 0.2])).toBeNull()
})

it('tracks peak-to-trough loss through missing prices and recovery', () => {
  const values = [100, 120, null, 90, 125]
  const result = drawdowns(values.map((value, i) => ({ date: String(i), value })))
  expect(result.series.map(({ value }) => value)).toEqual([0, 0, null, -0.25, 0])
  expect(result.maximum).toBe(-0.25)
  expect(drawdowns([]).maximum).toBeNull()
})

it('ranks drawdown episodes and measures only observed recoveries in calendar days', () => {
  const prices = [
    { date: '2026-01-02', value: 100 },
    { date: '2026-01-05', value: 100 },
    { date: '2026-01-06', value: 90 },
    { date: '2026-01-07', value: null },
    { date: '2026-01-08', value: 100 },
    { date: '2026-01-09', value: 75 },
    { date: '2026-01-12', value: 80 },
  ]
  expect(drawdownEpisodes(prices)).toEqual([
    {
      peak: '2026-01-08',
      trough: '2026-01-09',
      recovered: null,
      loss: -0.25,
      declineDays: 1,
      recoveryDays: null,
    },
    {
      peak: '2026-01-05',
      trough: '2026-01-06',
      recovered: '2026-01-08',
      loss: expect.closeTo(-0.1),
      declineDays: 1,
      recoveryDays: 2,
    },
  ])
  expect(drawdownEpisodes(prices.slice(0, 2))).toEqual([])
})
