import type { AnalyticsResponse } from '../../domain/types'
import { usePresentation } from '../../i18n/presentation'

export function BenchmarksTable({
  data,
  benchmark = 'all',
}: {
  data: AnalyticsResponse
  benchmark?: string
}) {
  const { t } = usePresentation()
  const { formatPercent, formatPercentagePoints } = usePresentation()
  const rows = (data.benchmarks ?? []).filter(
    ({ symbol }) => benchmark === 'all' || symbol === benchmark,
  )
  return (
    <table className="desk-table">
      <thead>
        <tr>
          <th scope="col">{t('Indice')}</th>
          <th scope="col">{t('Volatilité')}</th>
          <th scope="col">{t('Écart du titre')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ symbol, name, volatility }) => (
          <tr key={symbol}>
            <th scope="row">{name}</th>
            <td>{formatPercent(volatility)}</td>
            <td>
              {formatPercentagePoints(
                volatility === null || data.summary.current === null
                  ? null
                  : (data.summary.current - volatility) * 100,
              )}
            </td>
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={3}>{t('Indices indisponibles pour cet instantané.')}</td>
          </tr>
        )}
      </tbody>
    </table>
  )
}
