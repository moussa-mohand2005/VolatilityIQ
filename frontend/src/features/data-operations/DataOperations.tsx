import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useQuery } from '@tanstack/react-query'
import { PipelineRuns } from './PipelineRuns'
import { QualityHistory } from './QualityObservations'
import { PipelineAdmin } from './PipelineAdmin'
import { PipelinePerformance } from './PipelinePerformance'
import { catalogDescriptions } from '../../i18n/translation'

type Operations = {
  snapshot_id: string
  provider: string
  retrieved_at: string
  expected_session: string
  scheduler?: {
    active: boolean
    status: string
    next_run_at: string | null
    heartbeat_at: string
  } | null
  transform_engine?: string
  lineage?: { id: string; name: string; type: string; depends_on: string[] }[]
  catalog?: {
    relation: string
    keys: string[]
    records: number
    columns: { name: string; type: string }[]
    layer?: string
    artifact?: string | null
    description?: string
    source?: string
    updated_at?: string
  }[]
  artifacts: { path: string; bytes: number; records: number | null }[]
  storage_layers?: { layer: string; files: number; bytes: number; records: number | null }[]
  instruments: {
    symbol: string
    records: number
    first_session: string
    last_session: string
    missing_sessions: number
  }[]
}

const layerNames: Record<string, string> = {
  bronze: 'Bronze',
  silver: 'Silver',
  gold: 'Gold',
  serving: 'Couche de service',
}

export function DataOperationsPage() {
  const { t, language } = usePresentation()
  const { dateLabel, numeric, timestamp } = usePresentation()
  const status = useQuery({
    queryKey: ['published-operations'],
    queryFn: async () => {
      const response = await fetch(apiUrl('/api/v1/data/operations'))
      if (!response.ok) throw new Error(t('Instantané indisponible'))
      return (await response.json()) as Operations
    },
    refetchInterval: 6000,
  })
  if (!status.data)
    return (
      <section className="page-stack">
        <PipelineAdmin />
        {status.isPending ? (
          <p role="status">{t('Lecture de l’instantané…')}</p>
        ) : (
          <p role="alert">{t('Diagnostic de l’instantané indisponible.')}</p>
        )}
        <PipelineRuns />
        <PipelinePerformance />
        <QualityHistory />
      </section>
    )
  const run = status.data
  const schedule = run.scheduler
  const schedulerLabels: Record<string, string> = {
    running: 'Collecte en cours',
    waiting: 'En attente',
    retry_wait: 'Nouvelle tentative planifiée',
    failed: 'Dernière tentative en échec',
    retry_limit: 'Limite de tentatives atteinte',
    writer_busy: 'Autre écriture en cours',
    incomplete: 'Données incomplètes',
    disabled: 'Planification désactivée',
    policy_error: 'Configuration indisponible',
  }
  return (
    <section className="page-stack">
      <PipelineAdmin />
      <article className="panel">
        <h2>{t('Instantané publié')}</h2>
        <dl className="instrument-facts">
          <div>
            <dt>{t('API et DuckDB')}</dt>
            <dd>{t('Lecture vérifiée')}</dd>
          </div>
          <div>
            <dt>Transformation</dt>
            <dd>{run.transform_engine === 'dbt' ? 'dbt / DuckDB' : t('DuckDB intégré')}</dd>
          </div>
          <div>
            <dt>{t('Source de la collecte')}</dt>
            <dd>{run.provider}</dd>
          </div>
          <div>
            <dt>{t('Dernière collecte publiée (UTC)')}</dt>
            <dd>{run.retrieved_at}</dd>
          </div>
          <div>
            <dt>{t('Dernière séance attendue')}</dt>
            <dd>{dateLabel(run.expected_session)}</dd>
          </div>
          <div>
            <dt>{t('Planificateur')}</dt>
            <dd>
              {schedule
                ? schedule.active
                  ? t(schedulerLabels[schedule.status] ?? schedule.status)
                  : t('Dernier signal expiré')
                : t('Aucun signal reçu')}
            </dd>
          </div>
          {schedule?.active && schedule.next_run_at && (
            <div>
              <dt>{t('Prochain créneau')}</dt>
              <dd>{timestamp(schedule.next_run_at)}</dd>
            </div>
          )}
          <div>
            <dt>{t('Identifiant')}</dt>
            <dd>{run.snapshot_id}</dd>
          </div>
          <div>
            <dt>{t('Instruments suivis')}</dt>
            <dd>{numeric(run.instruments.length)}</dd>
          </div>
          <div>
            <dt>{t('Observations en stockage')}</dt>
            <dd>
              {numeric(
                run.instruments.reduce((total, instrument) => total + instrument.records, 0),
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Stockage')}</dt>
            <dd>
              {run.artifacts.length}
              {' ' + t('fichiers ·')}{' '}
              {numeric(run.artifacts.reduce((sum, file) => sum + file.bytes, 0))} {t('octets')}
            </dd>
          </div>
        </dl>
      </article>
      <article className="panel">
        <h2>{t('Couverture et fraîcheur')}</h2>
        <div className="table-scroll">
          <table className="desk-table">
            <thead>
              <tr>
                <th scope="col">Instrument</th>
                <th scope="col">{t('Lignes')}</th>
                <th scope="col">{t('Première séance')}</th>
                <th scope="col">{t('Dernière séance')}</th>
                <th scope="col">{t('Séances manquantes')}</th>
                <th scope="col">{t('État')}</th>
              </tr>
            </thead>
            <tbody>
              {run.instruments.map((item) => (
                <tr key={item.symbol}>
                  <th scope="row">{item.symbol}</th>
                  <td>{item.records}</td>
                  <td>{dateLabel(item.first_session)}</td>
                  <td>{dateLabel(item.last_session)}</td>
                  <td>{item.missing_sessions}</td>
                  <td>{item.last_session < run.expected_session ? t('En retard') : t('À jour')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
      <article className="panel">
        <h2>{t('Catalogue de l’instantané')}</h2>
        {Boolean(run.storage_layers?.length) && (
          <table className="desk-table">
            <thead>
              <tr>
                <th scope="col">{t('Couche')}</th>
                <th scope="col">{t('Fichiers')}</th>
                <th scope="col">{t('Octets')}</th>
                <th scope="col">{t('Lignes')}</th>
              </tr>
            </thead>
            <tbody>
              {run.storage_layers?.map((layer) => (
                <tr key={layer.layer}>
                  <th scope="row">{t(layerNames[layer.layer] ?? layer.layer)}</th>
                  <td>{numeric(layer.files)}</td>
                  <td>{numeric(layer.bytes)}</td>
                  <td>{numeric(layer.records)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <table className="desk-table">
          <thead>
            <tr>
              <th scope="col">{t('Artefact')}</th>
              <th scope="col">{t('Octets')}</th>
              <th scope="col">{t('Lignes')}</th>
            </tr>
          </thead>
          <tbody>
            {run.artifacts.map((file) => (
              <tr key={file.path}>
                <th scope="row">{file.path}</th>
                <td>{numeric(file.bytes)}</td>
                <td>{numeric(file.records)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
      <PipelineRuns />
      <PipelinePerformance />
      <QualityHistory />
      {Boolean(run.catalog?.length) && (
        <article className="panel">
          <h2>{t('Schéma des relations')}</h2>
          {run.catalog?.map((relation) => (
            <details className="quality-details" key={relation.relation}>
              <summary>
                {relation.relation} · {numeric(relation.records)}
                {' ' + t('lignes')}
              </summary>
              <p className="analysis-note">
                {t('Clé métier :') + ' '}
                {relation.keys.join(', ')}
              </p>
              {relation.description && (
                <p className="analysis-note">
                  {language === 'fr'
                    ? (catalogDescriptions[relation.description] ?? relation.description)
                    : relation.description}
                </p>
              )}
              {relation.layer && (
                <dl className="instrument-facts">
                  <div>
                    <dt>{t('Couche')}</dt>
                    <dd>{t(layerNames[relation.layer] ?? relation.layer)}</dd>
                  </div>
                  <div>
                    <dt>{t('Source')}</dt>
                    <dd>{relation.source}</dd>
                  </div>
                  <div>
                    <dt>{t('Dernière collecte publiée (UTC)')}</dt>
                    <dd>{timestamp(relation.updated_at)}</dd>
                  </div>
                  {relation.artifact && (
                    <div>
                      <dt>{t('Artefact')}</dt>
                      <dd>
                        {relation.artifact} ·{' '}
                        {numeric(
                          run.artifacts.find((file) => file.path === relation.artifact)?.bytes,
                        )}{' '}
                        {t('octets')}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Champ')}</th>
                    <th scope="col">{t('Type DuckDB')}</th>
                  </tr>
                </thead>
                <tbody>
                  {relation.columns.map((column) => (
                    <tr key={column.name}>
                      <th scope="row">{column.name}</th>
                      <td>{column.type}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
        </article>
      )}
      <article className="panel">
        <h2>{t('Lineage des modèles')}</h2>
        {!run.lineage?.length ? (
          <p className="analysis-note">{t('Aucun graphe dbt publié pour cet instantané.')}</p>
        ) : (
          <table className="desk-table">
            <thead>
              <tr>
                <th scope="col">{t('Nœud')}</th>
                <th scope="col">Type</th>
                <th scope="col">{t('Dépendances directes')}</th>
              </tr>
            </thead>
            <tbody>
              {run.lineage.map((node) => (
                <tr key={node.id}>
                  <th scope="row">{node.name}</th>
                  <td>{node.type === 'source' ? 'Source' : t('Modèle')}</td>
                  <td>
                    {node.depends_on
                      .map((id) => run.lineage?.find((entry) => entry.id === id)?.name ?? id)
                      .join(', ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </article>
    </section>
  )
}
