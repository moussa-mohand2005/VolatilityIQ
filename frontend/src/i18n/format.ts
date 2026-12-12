export type Language = 'fr' | 'en'
export type NumberLocale = 'fr-FR' | 'en-GB' | 'en-US'
export type DateFormat = 'locale' | 'iso'

const unavailable = '—'

export function createFormatters(
  language: Language,
  numberLocale: NumberLocale,
  dateFormat: DateFormat,
) {
  const dateLocale = language === 'fr' ? 'fr-FR' : 'en-GB'
  const region = new Intl.DateTimeFormat(dateLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  const decimals = new Intl.NumberFormat(numberLocale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    useGrouping: false,
  })
  const numeric = (
    value: number | null | undefined,
    options: Intl.NumberFormatOptions = { maximumFractionDigits: 2 },
  ) => (value == null ? unavailable : value.toLocaleString(numberLocale, options))

  const formatPercent = (value: number | null | undefined) =>
    value == null ? unavailable : `${decimals.format(value * 100)} %`

  const formatPercentile = (value: number | null | undefined) => {
    if (value == null) return unavailable
    const rank = Math.round(value)
    if (language === 'fr') return `${rank}e`
    const ending = rank % 100
    const suffix =
      ending >= 11 && ending <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][rank % 10] ?? 'th')
    return `${rank}${suffix}`
  }

  const formatPercentagePoints = (value: number | null | undefined) => {
    if (value == null) return unavailable
    return `${value < 0 ? '−' : '+'}${decimals.format(Math.abs(value))} ${language === 'fr' ? 'points' : 'pp'}`
  }

  const dateLabel = (value: string | null | undefined) => {
    if (!value) return unavailable
    const session = new Date(value + 'T12:00:00Z')
    if (!Number.isFinite(session.valueOf())) return unavailable
    return dateFormat === 'iso' ? value : region.format(session)
  }

  const timestamp = (value: string | null | undefined, timeZone = 'UTC') => {
    if (!value) return unavailable
    const instant = new Date(value)
    if (!Number.isFinite(instant.valueOf())) return unavailable
    if (dateFormat === 'iso' && timeZone === 'UTC')
      return instant.toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
    const text = new Intl.DateTimeFormat(dateFormat === 'iso' ? 'sv-SE' : dateLocale, {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone,
    }).format(instant)
    return timeZone === 'UTC' ? `${text} UTC` : text
  }
  return { numeric, formatPercent, formatPercentile, formatPercentagePoints, dateLabel, timestamp }
}

export const { formatPercent, formatPercentile, formatPercentagePoints } = createFormatters(
  'fr',
  'fr-FR',
  'locale',
)
