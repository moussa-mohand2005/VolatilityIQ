import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { QualityChecks, type QualityObservation } from './QualityObservations'

type Run = {
  run_id: string
  provider: string
  trigger: string
  job_id?: string | null
  status: string
  started_at: string
  ended_at: string | null
  duration_ms: number | null
  records: number | null
  snapshot_id: string | null
  error_code: string | null
}

type Stage = {
  stage: string
  symbol: string | null
  status: string
  started_at: string
  ended_at: string | null
  duration_ms: number | null
  records: number | null
  missing_sessions: number | null
}

type Event = {
  at: string
  level: string
  code: string
  stage: string | null
  symbol: string | null
  error_type: string | null
  attempt: number | null
}

type Details = Run & {
  stages: Stage[]
  events: Event[]
  quality?: QualityObservation[]
  models?: { node: string; status: string; duration_ms: number; failures: number | null }[]
}

const statusLabels: Record<string, string> = {
  running: 'En cours',
  retrying: 'Nouvelle tentative',
  success: 'Réussi',
  failed: 'Échec',
  interrupted: 'Interrompu',
}

export const stageLabels: Record<string, string> = {
  session_calendar: 'Calendrier',
  extraction: 'Extraction',
  normalization: 'Normalisation',
  validation: 'Contrôles Pandera',
  metrics: 'Calcul des indicateurs',
  bronze: 'Bronze',
  bronze_reuse: 'Relecture Bronze',
  silver: 'Silver',
  gold: 'Gold',
  serving: 'DuckDB',
  dbt: 'Modèles et tests dbt',
  publication: 'Publication',
}

const triggerLabels: Record<string, string> = {
  manual: 'Manuel',
  scheduled: 'Planifié',
  retry: 'Relance',
  backfill: 'Rattrapage',
  instrument: 'Actualisation ciblée',
  rebuild: 'Reconstruction',
}
const pageSize = 30

async function read<T>(url: string): Promise<T> {
  const response = await fetch(apiUrl(url))
  if (!response.ok) throw new Error('Journal indisponible')
  return (await response.json()) as T
}

function Status({ value }: { value: string }) {
  const { t } = usePresentation()
  return (
    <span className={`pipeline-status status-${value}`}>{t(statusLabels[value] ?? value)}</span>
  )
}

export function PipelineRuns() {
  const { t } = usePresentation()
  const { timestamp, numeric } = usePresentation()
  const duration = (value: number | null) =>
    value === null ? '—' : `${numeric(value / 1000, { maximumFractionDigits: 3 })} s`
  const [selection, setSelection] = useState<string>()
  const [status, setStatus] = useState('all')
  const [severity, setSeverity] = useState('all')
  const [search, setSearch] = useState('')
  const [pages, setPages] = useState<string[]>([])
  const before = pages.at(-1)
  const history = useQuery({
    queryKey: ['pipeline-runs', before, status],
    queryFn: () => {
      const params = new URLSearchParams({ limit: String(pageSize + 1) })
      if (before) params.set('before', before)
      if (status !== 'all') params.set('status', status)
      return read<Run[]>('/api/v1/data/runs?' + params)
    },
    refetchInterval: before ? false : 4000,
  })
  const runs = history.data ?? []
  const visible = runs.slice(0, pageSize)
  const older = runs.length > pageSize ? visible.at(-1)?.run_id : undefined
  const id = visible.find((run) => run.run_id === selection)?.run_id ?? visible[0]?.run_id
  const details = useQuery({
    queryKey: ['pipeline-run', id],
    queryFn: () => read<Details>(`/api/v1/data/runs/${id}`),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data?.status === 'running' ? 1500 : false),
  })
  const term = search.trim().toLowerCase()
  const events =
    details.data?.events.filter(
      (event) =>
        (severity === 'all' || event.level === severity) &&
        [
          event.code,
          event.stage,
          event.symbol,
          event.error_type,
          event.at,
          details.data?.run_id,
        ].some((value) => value?.toLowerCase().includes(term)),
    ) ?? []

  return (
    <section className="page-stack" aria-label={t('Exécutions du pipeline')}>
      <article className="panel">
        <div className="report-heading">
          <h2>{t('Historique du pipeline')}</h2>
          <div className="control-group">
            <label htmlFor="run-status">{t('État des exécutions')}</label>
            <select
              id="run-status"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPages([])
                setSelection(undefined)
              }}
            >
              <option value="all">{t('Tous')}</option>
              {['running', 'success', 'failed', 'interrupted'].map((value) => (
                <option key={value} value={value}>
                  {t(statusLabels[value])}
                </option>
              ))}
            </select>
          </div>
        </div>
        {history.isPending && <p role="status">{t('Lecture du journal…')}</p>}
        {history.isError && <p role="alert">{t('Historique indisponible.')}</p>}
        {history.isSuccess && !visible.length && (
          <p className="analysis-note">{t('Aucune exécution enregistrée pour ce filtre.')}</p>
        )}
        {visible.length > 0 && (
          <div className="table-scroll">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">{t('Exécution')}</th>
                  <th scope="col">{t('Déclencheur')}</th>
                  <th scope="col">{t('Début')}</th>
                  <th scope="col">{t('Fin')}</th>
                  <th scope="col">{t('Durée')}</th>
                  <th scope="col">{t('Lignes publiées')}</th>
                  <th scope="col">{t('État')}</th>
                  <th scope="col">{t('Erreur')}</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((run) => (
                  <tr key={run.run_id}>
                    <th scope="row">
                      <button
                        type="button"
                        className="run-link"
                        aria-pressed={id === run.run_id}
                        title={run.run_id}
                        onClick={() => setSelection(run.run_id)}
                      >
                        {run.run_id.slice(0, 10)}
                      </button>
                    </th>
                    <td>{t(triggerLabels[run.trigger] ?? run.trigger)}</td>
                    <td>{timestamp(run.started_at)}</td>
                    <td>{timestamp(run.ended_at)}</td>
                    <td>{duration(run.duration_ms)}</td>
                    <td>{run.records ?? '—'}</td>
                    <td>
                      <Status value={run.status} />
                    </td>
                    <td>{run.error_code ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(pages.length > 0 || older) && (
          <div className="report-heading">
            <button
              type="button"
              className="retry-button"
              disabled={!pages.length}
              onClick={() => {
                setPages(pages.slice(0, -1))
                setSelection(undefined)
              }}
            >
              {t('Exécutions plus récentes')}
            </button>
            <button
              type="button"
              className="retry-button"
              disabled={!older}
              onClick={() => {
                if (older) setPages([...pages, older])
                setSelection(undefined)
              }}
            >
              {t('Exécutions plus anciennes')}
            </button>
          </div>
        )}
      </article>
      {details.isError && <p role="alert">{t('Détails de l’exécution indisponibles.')}</p>}
      {details.data && (
        <>
          <article className="panel">
            <h2>{t('Étapes de l’exécution')}</h2>
            <p className="analysis-note">
              {details.data.run_id} · {details.data.provider}
              {details.data.job_id && ` · Demande ${details.data.job_id.slice(0, 10)}`}
            </p>
            <div className="table-scroll">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Étape')}</th>
                    <th scope="col">Instrument</th>
                    <th scope="col">{t('Début')}</th>
                    <th scope="col">{t('Fin')}</th>
                    <th scope="col">{t('Durée')}</th>
                    <th scope="col">{t('Lignes')}</th>
                    <th scope="col">{t('Lacunes')}</th>
                    <th scope="col">{t('État')}</th>
                  </tr>
                </thead>
                <tbody>
                  {details.data.stages.map((stage) => (
                    <tr key={`${stage.stage}-${stage.symbol ?? ''}`}>
                      <th scope="row">{t(stageLabels[stage.stage] ?? stage.stage)}</th>
                      <td>{stage.symbol ?? '—'}</td>
                      <td>{timestamp(stage.started_at)}</td>
                      <td>{timestamp(stage.ended_at)}</td>
                      <td>{duration(stage.duration_ms)}</td>
                      <td>{stage.records ?? '—'}</td>
                      <td>{stage.missing_sessions ?? '—'}</td>
                      <td>
                        <Status value={stage.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <QualityChecks observations={details.data.quality ?? []} />
          {Boolean(details.data.models?.length) && (
            <article className="panel">
              <h2>{t('Résultats dbt')}</h2>
              <div className="table-scroll">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('Modèle ou test')}</th>
                      <th scope="col">{t('État')}</th>
                      <th scope="col">{t('Durée')}</th>
                      <th scope="col">{t('Échecs')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {details.data.models?.map((model) => (
                      <tr key={model.node}>
                        <th scope="row">{model.node.replace('.volatilityiq_warehouse.', ' · ')}</th>
                        <td>{model.status}</td>
                        <td>{duration(model.duration_ms)}</td>
                        <td>{model.failures ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          )}
          <article className="panel">
            <h2>{t('Journaux d’exécution')}</h2>
            <div className="controls">
              <div className="control-group">
                <label htmlFor="log-level">{t('Niveau')}</label>
                <select
                  id="log-level"
                  value={severity}
                  onChange={(event) => setSeverity(event.target.value)}
                >
                  <option value="all">{t('Tous')}</option>
                  {['INFO', 'WARNING', 'ERROR'].map((level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  ))}
                </select>
              </div>
              <div className="control-group">
                <label htmlFor="log-search">
                  {t('Étape, instrument, code, date ou identifiant')}
                </label>
                <input
                  id="log-search"
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            {!events.length ? (
              <p className="analysis-note">{t('Aucun événement pour ce filtre.')}</p>
            ) : (
              <div className="table-scroll">
                <table className="desk-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('Événement')}</th>
                      <th scope="col">{t('Heure')}</th>
                      <th scope="col">{t('Niveau')}</th>
                      <th scope="col">Instrument</th>
                      <th scope="col">{t('Erreur')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event, index) => (
                      <tr key={`${event.at}-${index}`}>
                        <th scope="row">{event.code}</th>
                        <td>{timestamp(event.at)}</td>
                        <td>{event.level}</td>
                        <td>{event.symbol ?? '—'}</td>
                        <td>{event.error_type ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </>
      )}
    </section>
  )
}
