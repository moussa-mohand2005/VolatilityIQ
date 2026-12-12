import type { AnalyticsResponse } from '../../domain/types'
import { usePresentation } from '../../i18n/presentation'
import { regimeText } from './regimeText'

export function RegimeMonitor({
  windows,
  boundaries,
}: {
  windows: { sessions: number; analysis?: AnalyticsResponse; pending: boolean }[]
  boundaries: [number, number, number, number]
}) {
  const { t } = usePresentation()
  const { formatPercent, formatPercentile, dateLabel } = usePresentation()
  const [low, typical, elevated, exceptional] = boundaries
  return (
    <section className="panel">
      <h2>{t('Régimes par fenêtre · instantané courant')}</h2>
      <table className="desk-table">
        <thead>
          <tr>
            <th scope="col">{t('Séances')}</th>
            <th scope="col">{t('Volatilité')}</th>
            <th scope="col">{t('Rang')}</th>
            <th scope="col">{t('Régime')}</th>
            <th scope="col">Date</th>
          </tr>
        </thead>
        <tbody>
          {windows.map(({ sessions, analysis, pending }) => (
            <tr key={sessions}>
              <th scope="row">{sessions}</th>
              <td>{formatPercent(analysis?.summary.current ?? null)}</td>
              <td>{formatPercentile(analysis?.summary.percentile ?? null)}</td>
              <td>{pending ? t('Chargement…') : t(regimeText(analysis?.summary.regime))}</td>
              <td>{dateLabel(analysis?.metadata.volatility_date)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="regime-scale" aria-label={t('Seuils du percentile')}>
        <span>
          {t('Très faible <') + ' '}
          {low}
        </span>
        <span>
          {t('Faible') + ' '}
          {low}–{typical}
        </span>
        <span>
          {t('Habituel') + ' '}
          {typical}–{elevated}
        </span>
        <span>
          {t('Élevé') + ' '}
          {elevated}–{exceptional}
        </span>
        <span>
          {t('Exceptionnel ≥') + ' '}
          {exceptional}
        </span>
      </div>
    </section>
  )
}
