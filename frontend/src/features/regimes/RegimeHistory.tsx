import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchRegimes } from '../../api/client'
import { RegimeTimeline } from '../../components/Charts'
import type { RegimeBoundaries, RegimeHistoryMode, VolatilityWindow } from '../../domain/types'
import { usePresentation } from '../../i18n/presentation'
import { regimeText } from './regimeText'

const alertNames = {
  regime_change: 'Changement de régime',
  high_percentile: 'Percentile élevé',
  robust_anomaly: 'Anomalie robuste',
}
type AlertKind = keyof typeof alertNames

export function RegimeHistory({
  symbol,
  start,
  end,
  window,
  referenceYears,
  snapshotId,
  alertLimits,
  boundaries,
  annualizationFactor,
}: {
  symbol: string
  start: string
  end: string
  window: VolatilityWindow
  referenceYears: number
  snapshotId: string
  alertLimits: { percentile: number; robust: number }
  boundaries: RegimeBoundaries
  annualizationFactor: number
}) {
  const { t } = usePresentation()
  const {
    formatPercent,
    formatPercentile,
    dateLabel,
    numeric: number,
    timestamp,
  } = usePresentation()
  const [limits, setLimits] = useState(alertLimits)
  const [kind, setKind] = useState<AlertKind | 'all'>('all')
  const [mode, setMode] = useState<RegimeHistoryMode>('as_known')
  const history = useQuery({
    queryKey: [
      'regime-history',
      snapshotId,
      symbol,
      start,
      end,
      window,
      referenceYears,
      limits,
      mode,
      boundaries,
      annualizationFactor,
    ],
    queryFn: () =>
      fetchRegimes(
        symbol,
        start,
        end,
        window,
        referenceYears,
        limits.percentile,
        limits.robust,
        mode,
        boundaries,
        annualizationFactor,
      ),
  })
  const data = history.data
  const alerts = (data?.alerts ?? [])
    .filter((entry) => kind === 'all' || entry.kind === kind)
    .reverse()
  const transitions = [...(data?.transitions ?? [])].reverse()
  const stress = [...(data?.stress_periods ?? [])].sort(
    (a, b) => b.peak_volatility - a.peak_volatility,
  )
  const current = data?.current
  const archivedSessions = data?.timeline.filter((point) => point.source_snapshot_id).length ?? 0
  return (
    <section className="page-stack" aria-label={t('Suivi des régimes historiques')}>
      <article className="panel">
        <div className="report-heading">
          <h2>{t('Régime à la dernière séance')}</h2>
          <div className="control-group">
            <label htmlFor="regime-history-mode">{t('Source de l’historique')}</label>
            <select
              id="regime-history-mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as RegimeHistoryMode)}
            >
              <option value="as_known">{t('Archives du jour')}</option>
              <option value="reconstructed">{t('Reconstitution historique')}</option>
            </select>
          </div>
        </div>
        {history.isPending && <p role="status">{t('Calcul de l’historique des régimes…')}</p>}
        {history.isError && <p role="alert">{t('Historique des régimes indisponible.')}</p>}
        {data && (
          <>
            <p className="analysis-note">
              {dateLabel(current?.date)}
              {data.mode === 'as_known' &&
                current?.date &&
                !current.source_snapshot_id &&
                ' ' + t('· Archive du jour indisponible')}
            </p>
            <div className="portfolio-metrics">
              <div>
                {t('Régime')}
                <strong>{t(regimeText(current?.regime))}</strong>
              </div>
              <div>
                {t('Volatilité')}
                <strong>{formatPercent(current?.volatility ?? null)}</strong>
              </div>
              <div>
                Percentile<strong>{formatPercentile(current?.percentile ?? null)}</strong>
              </div>
              <div>
                {t('Score Z')}
                <strong>{number(current?.z_score)}</strong>
              </div>
              <div>
                {t('Z robuste')}
                <strong>{number(current?.robust_z)}</strong>
              </div>
              <div>
                {t('Référence')}
                <strong>
                  {current?.reference_count ?? 0}
                  {' ' + t('séances')}
                </strong>
              </div>
            </div>
          </>
        )}
      </article>
      {data && (
        <>
          <article className="panel">
            <h2>{t('Historique des régimes')}</h2>
            {data.mode === 'as_known' && (
              <p className="analysis-note">
                {archivedSessions}
                {' ' + t('séances archivées sur') + ' '}
                {data.timeline.length}
              </p>
            )}
            {data.classified_sessions ? (
              <RegimeTimeline timeline={data.timeline} />
            ) : (
              <p className="analysis-note">
                {data.mode === 'as_known' && !archivedSessions
                  ? t('Aucune archive du jour sur cette période.')
                  : t('Aucune séance classée. Il faut {count} observations antérieures.', {
                      count: data.classification_min_observations,
                    })}
              </p>
            )}
            <div className="regime-scale" aria-label={t('Part des séances classées')}>
              {Object.entries(data.distribution).map(([regime, count]) => (
                <span key={regime}>
                  {t(regimeText(regime))} ·{' '}
                  {data.classified_sessions ? formatPercent(count / data.classified_sessions) : '—'}
                </span>
              ))}
            </div>
            <details className="quality-details">
              <summary>{t('Historique et provenance')}</summary>
              <p className="analysis-note">
                {t(
                  'Chaque point utilise la volatilité de la séance et une référence qui s’arrête avant cette séance. Une fenêtre incomplète coupe le tracé et le suivi des transitions.',
                )}
              </p>
              {data.mode === 'as_known' ? (
                <p className="analysis-note">
                  Source {data.provider}
                  {t('. Les séances sans archive collectée le jour même restent vides.')}{' '}
                  {current?.source_retrieved_at &&
                    t('Dernière séance : instantané {snapshot}, collecté le {time} (Xetra).', {
                      snapshot: current.source_snapshot_id?.slice(0, 10) ?? '—',
                      time: timestamp(current.source_retrieved_at, 'Europe/Berlin'),
                    })}
                </p>
              ) : (
                <p className="analysis-note">
                  {t('Reconstitution depuis l’instantané') + ' '}
                  {data.snapshot_id.slice(0, 10)}
                  {t(', collecté le')} {timestamp(data.source_vintage_retrieved_at)}
                  {t(
                    '. Des corrections ultérieures du fournisseur peuvent modifier les résultats passés.',
                  )}
                </p>
              )}
            </details>
          </article>
          <article className="panel">
            <h2>{t('Centre d’alertes')}</h2>
            <form
              className="operator-form"
              onSubmit={(event) => {
                event.preventDefault()
                const form = new FormData(event.currentTarget)
                setLimits({
                  percentile: Number(form.get('percentile')),
                  robust: Number(form.get('robust')),
                })
              }}
            >
              <div className="control-group">
                <label htmlFor="percentile-threshold">{t('Seuil percentile')}</label>
                <input
                  id="percentile-threshold"
                  name="percentile"
                  type="number"
                  min="0.1"
                  max="100"
                  step="0.1"
                  defaultValue={limits.percentile}
                  required
                />
              </div>
              <div className="control-group">
                <label htmlFor="robust-threshold">{t('Seuil Z robuste')}</label>
                <input
                  id="robust-threshold"
                  name="robust"
                  type="number"
                  min="0.1"
                  max="100"
                  step="0.1"
                  defaultValue={limits.robust}
                  required
                />
              </div>
              <button className="retry-button" type="submit">
                {t('Appliquer les seuils')}
              </button>
              <div className="control-group">
                <label htmlFor="alert-kind">{t('Type d’alerte')}</label>
                <select
                  id="alert-kind"
                  value={kind}
                  onChange={(event) => setKind(event.target.value as typeof kind)}
                >
                  <option value="all">{t('Tous')}</option>
                  {Object.entries(alertNames).map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </div>
            </form>
            <p className="analysis-note">
              {alerts.length}
              {' ' +
                t(
                  'événements. Les seuils déclenchent une alerte lorsqu’ils sont franchis à la hausse.',
                )}
            </p>
            <div
              className="table-scroll regime-events"
              tabIndex={0}
              aria-label={t('Liste des alertes')}
            >
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Séance')}</th>
                    <th scope="col">{t('Alerte')}</th>
                    <th scope="col">{t('Régime')}</th>
                    <th scope="col">{t('Valeur')}</th>
                    <th scope="col">{t('Seuil')}</th>
                  </tr>
                </thead>
                <tbody>
                  {!alerts.length && (
                    <tr>
                      <td colSpan={5}>{t('Aucune alerte sur la période.')}</td>
                    </tr>
                  )}
                  {alerts.map((entry) => (
                    <tr key={`${entry.date}-${entry.kind}`}>
                      <th scope="row">{dateLabel(entry.date)}</th>
                      <td>{t(alertNames[entry.kind])}</td>
                      <td>{t(regimeText(entry.regime))}</td>
                      <td>{number(entry.value)}</td>
                      <td>{number(entry.threshold)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="panel">
            <h2>Transitions</h2>
            <p className="analysis-note">
              {transitions.length}
              {' ' + t('changements de régime.')}
            </p>
            <div
              className="table-scroll regime-events"
              tabIndex={0}
              aria-label={t('Liste des transitions')}
            >
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">{t('Avant')}</th>
                    <th scope="col">{t('Après')}</th>
                    <th scope="col">{t('Durée précédente')}</th>
                    <th scope="col">{t('Volatilité')}</th>
                  </tr>
                </thead>
                <tbody>
                  {!transitions.length && (
                    <tr>
                      <td colSpan={5}>{t('Aucune transition sur la période.')}</td>
                    </tr>
                  )}
                  {transitions.map((entry) => (
                    <tr key={entry.date}>
                      <th scope="row">{dateLabel(entry.date)}</th>
                      <td>{t(regimeText(entry.previous))}</td>
                      <td>{t(regimeText(entry.current))}</td>
                      <td>
                        {entry.previous_sessions}
                        {' ' + t('séances')}
                      </td>
                      <td>{formatPercent(entry.volatility)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="panel">
            <h2>{t('Périodes de stress')}</h2>
            <p className="analysis-note">
              {t(
                'Séances consécutives en régime exceptionnel · jusqu’aux 10 pics les plus élevés.',
              )}
            </p>
            <div className="table-scroll">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Début')}</th>
                    <th scope="col">{t('Dernière séance observée')}</th>
                    <th scope="col">{t('Séances')}</th>
                    <th scope="col">{t('Pic')}</th>
                  </tr>
                </thead>
                <tbody>
                  {stress.slice(0, 10).map((entry) => (
                    <tr key={entry.start}>
                      <th scope="row">{dateLabel(entry.start)}</th>
                      <td>{dateLabel(entry.end)}</td>
                      <td>{entry.sessions}</td>
                      <td>{formatPercent(entry.peak_volatility)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        </>
      )}
    </section>
  )
}
