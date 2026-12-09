import { describe, expect, it } from 'vitest'
import { formatPercent, formatPercentagePoints, formatPercentile } from './format'

describe('financial formatting', () => {
  it('converts API decimal volatility to a displayed percentage', () => {
    expect(formatPercent(0.324)).toBe('32,4 %')
  })

  it('shows unavailable values as a dash', () => {
    expect(formatPercent(null)).toBe('—')
    expect(formatPercentile(null)).toBe('—')
  })

  it('distinguishes percentage points from relative percent', () => {
    expect(formatPercentagePoints(7.6)).toBe('+7,6 points')
    expect(formatPercentagePoints(-2.3)).toBe('−2,3 points')
  })
})
