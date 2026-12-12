import { describe, expect, it } from 'vitest'
import { createFormatters, formatPercent, formatPercentagePoints, formatPercentile } from './format'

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

  it('keeps market session dates in UTC and supports independent number formats', () => {
    const international = createFormatters('fr', 'en-GB', 'iso')
    expect(international.formatPercent(0.324)).toBe('32.4 %')
    expect(international.formatPercentile(76)).toBe('76e')
    expect(international.dateLabel('2026-12-10')).toBe('2026-12-10')
    expect(international.timestamp('2026-12-10T23:30:00-02:00')).toBe('2026-12-11 01:30 UTC')
    expect(createFormatters('en', 'fr-FR', 'locale').formatPercentile(22)).toBe('22nd')
  })
})
