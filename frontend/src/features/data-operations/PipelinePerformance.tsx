import { useQuery } from '@tanstack/react-query'
import { AssetCurves } from '../../components/Charts'
import { apiUrl } from '../../api/url'
import { stageLabels } from './PipelineRuns'
import { usePresentation } from '../../i18n/presentation'

type Performance = {
  completed: number
  failed: number
  interrupted: number
  success_rate: number | null
  last_success_at: string | null
  runs: {
    run_id: string
    started_at: string
    duration_ms: number | null
    processed_records: number | null
  }[]
  sources: { provider: string; attempts: number; failed: number; median_ms: number }[]
  stages: { stage: string; samples: number; median_ms: number }[]
}

export function PipelinePerformance() {
  const { t, numeric, timestamp, formatPercent } = usePresentation()
  const query = useQuery({
    queryKey: ['pipeline-performance'],
    queryFn: async () => {
      const response = await fetch(apiUrl('/api/v1/data/performance'))
      if (!response.ok) throw new Error('Pipeline performance unavailable')
      return (await response.json()) as Performance
    },
    refetchInterval: 6000,
  })
  const performance = query.data
  const seconds = (value: number) => `${numeric(value / 1000, { maximumFractionDigits: 3 })} s`
  const durationSeries =
    performance?.runs.map(({ started_at, duration_ms }) => ({
      date: started_at,
      value: duration_ms === null ? null : duration_ms / 1000,
    })) ?? []
  const recordSeries =
    performance?.runs.map(({ started_at, processed_records }) => ({
      date: started_at,
      value: processed_records,
    })) ?? []
  return (
    <article className="panel">
      <h2>{t('Performance du pipeline')}</h2>
      {query.isPending && <p role="status">{t('Lecture des mesures…')}</p>}
      {query.isError && <p role="alert">{t('Mesures du pipeline indisponibles.')}</p>}
      {performance && !performance.runs.length && <p>{t('Aucune exécution enregistrée.')}</p>}
      {performance && performance.runs.length > 0 && (
        <>
          <dl className="instrument-facts">
            <div>
              <dt>{t('Exécutions terminées')}</dt>
              <dd>{numeric(performance.completed)}</dd>
            </div>
            <div>
              <dt>{t('Taux de réussite')}</dt>
              <dd>{formatPercent(performance.success_rate)}</dd>
            </div>
            <div>
              <dt>{t('Exécutions en échec')}</dt>
              <dd>{numeric(performance.failed)}</dd>
            </div>
            <div>
              <dt>{t('Exécutions interrompues')}</dt>
              <dd>{numeric(performance.interrupted)}</dd>
            </div>
            <div>
              <dt>{t('Dernière exécution réussie')}</dt>
              <dd>{timestamp(performance.last_success_at)}</dd>
            </div>
          </dl>
          <div className="chart-grid">
            {durationSeries.some(({ value }) => value != null) && (
              <AssetCurves
                markers
                label={t('Durée (s)')}
                data={[{ name: t('Durée'), points: durationSeries }]}
              />
            )}
            {recordSeries.some(({ value }) => value != null) && (
              <AssetCurves
                markers
                label={t('Lignes contrôlées')}
                data={[{ name: t('Lignes contrôlées'), points: recordSeries }]}
              />
            )}
          </div>
          <h3>{t('Temps de réponse des sources')}</h3>
          {performance.sources.length ? (
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">{t('Source')}</th>
                  <th scope="col">{t('Tentatives mesurées')}</th>
                  <th scope="col">{t('Échecs')}</th>
                  <th scope="col">{t('Durée médiane')}</th>
                </tr>
              </thead>
              <tbody>
                {performance.sources.map((row) => (
                  <tr key={row.provider}>
                    <th scope="row">{row.provider}</th>
                    <td>{numeric(row.attempts)}</td>
                    <td>{numeric(row.failed)}</td>
                    <td>{seconds(row.median_ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="analysis-note">
              {t('Aucune tentative mesurée sur les exécutions affichées.')}
            </p>
          )}
          {performance.stages.length > 0 && (
            <>
              <h3>{t('Durée médiane par étape')}</h3>
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Étape')}</th>
                    <th scope="col">{t('Mesures')}</th>
                    <th scope="col">{t('Durée médiane')}</th>
                  </tr>
                </thead>
                <tbody>
                  {performance.stages.map((row) => (
                    <tr key={row.stage}>
                      <th scope="row">{t(stageLabels[row.stage] ?? row.stage)}</th>
                      <td>{numeric(row.samples)}</td>
                      <td>{seconds(row.median_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </>
      )}
    </article>
  )
}
