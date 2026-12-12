import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

export type QualityObservation = {
  symbol: string
  rows_checked: number
  rows_rejected: number | null
  expected_sessions: number | null
  observed_sessions: number | null
  missing_sessions: string[]
  quarantined: boolean
  checks: {
    code: string
    column: string | null
    status: 'passed' | 'warning' | 'failed'
    affected_rows: number | null
    sample_positions: number[]
  }[]
}

const labels = { passed: 'Réussi', warning: 'Alerte', failed: 'Échec' }

function coverage(row: QualityObservation) {
  if (!row.expected_sessions || row.observed_sessions === null) return null
  return row.observed_sessions / row.expected_sessions
}

export function QualityChecks({ observations }: { observations: QualityObservation[] }) {
  const { t } = usePresentation()
  const { formatPercent } = usePresentation()
  if (!observations.length) return null
  return (
    <article className="panel">
      <h2>{t('Résultats de validation')}</h2>
      {observations.map((row) => (
        <details
          className="quality-details"
          key={row.symbol}
          open={row.checks.some((check) => check.status === 'failed')}
        >
          <summary>
            {row.symbol} · {row.rows_checked}
            {' ' + t('lignes examinées · Couverture') + ' '}
            {formatPercent(coverage(row))}
            {row.quarantined ? ' ' + t('· Quarantaine locale') : ''}
          </summary>
          {row.missing_sessions.length > 0 && (
            <p className="analysis-note">
              {t('Séances manquantes :') + ' '}
              {row.missing_sessions.join(', ')}
            </p>
          )}
          <div className="table-scroll">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">{t('Règle')}</th>
                  <th scope="col">{t('Champ')}</th>
                  <th scope="col">{t('État')}</th>
                  <th scope="col">{t('Lignes')}</th>
                  <th scope="col">{t('Positions (base 0)')}</th>
                </tr>
              </thead>
              <tbody>
                {row.checks.map((check) => (
                  <tr key={`${check.code}-${check.column ?? ''}`}>
                    <th scope="row">{check.code}</th>
                    <td>{check.column ?? '—'}</td>
                    <td>{t(labels[check.status])}</td>
                    <td>{check.affected_rows ?? '—'}</td>
                    <td>
                      {check.sample_positions.length ? check.sample_positions.join(', ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </article>
  )
}

type Entry = {
  run_id: string
  started_at: string
  provider: string
  observation: QualityObservation
}

export function QualityHistory() {
  const { t } = usePresentation()
  const { timestamp, formatPercent } = usePresentation()
  const [symbol, setSymbol] = useState('')
  const query = useQuery({
    queryKey: ['quality-history'],
    queryFn: async () => {
      const response = await fetch(apiUrl('/api/v1/data/quality'))
      if (!response.ok) throw new Error(t('Historique de qualité indisponible'))
      return (await response.json()) as Entry[]
    },
    refetchInterval: 6000,
  })
  const entries = query.data ?? []
  const symbols = [...new Set(entries.map(({ observation }) => observation.symbol))].sort()
  const visible = entries.filter(({ observation }) => !symbol || observation.symbol === symbol)
  return (
    <article className="panel">
      <div className="report-heading">
        <h2>{t('Historique de la qualité')}</h2>
        <div className="control-group">
          <label htmlFor="quality-symbol">{t('Instrument contrôlé')}</label>
          <select
            id="quality-symbol"
            value={symbol}
            onChange={(event) => setSymbol(event.target.value)}
          >
            <option value="">{t('Tous')}</option>
            {symbols.map((key) => (
              <option key={key} value={key}>
                {key}
              </option>
            ))}
          </select>
        </div>
      </div>
      {query.isPending && <p role="status">{t('Lecture de l’historique qualité…')}</p>}
      {query.isError && <p className="analysis-note">{t('Historique qualité indisponible.')}</p>}
      {query.isSuccess && !visible.length && (
        <p className="analysis-note">{t('Aucun contrôle enregistré.')}</p>
      )}
      {visible.length > 0 && (
        <div className="table-scroll">
          <table className="desk-table">
            <thead>
              <tr>
                <th scope="col">Instrument</th>
                <th scope="col">{t('Exécution')}</th>
                <th scope="col">{t('Début')}</th>
                <th scope="col">{t('Couverture')}</th>
                <th scope="col">{t('Contrôlées')}</th>
                <th scope="col">{t('Rejetées')}</th>
                <th scope="col">{t('Règles en échec')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(({ run_id, started_at, observation }) => (
                <tr key={`${run_id}-${observation.symbol}`}>
                  <th scope="row">{observation.symbol}</th>
                  <td title={run_id}>{run_id.slice(0, 10)}</td>
                  <td>{timestamp(started_at)}</td>
                  <td>{formatPercent(coverage(observation))}</td>
                  <td>{observation.rows_checked}</td>
                  <td>{observation.rows_rejected ?? '—'}</td>
                  <td>{observation.checks.filter((check) => check.status === 'failed').length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </article>
  )
}
