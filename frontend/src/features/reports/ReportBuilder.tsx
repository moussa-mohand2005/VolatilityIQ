import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { RegimeBoundaries, VolatilityWindow } from '../../domain/types'

const kinds = {
  volatility: 'Analyse de volatilité',
  risk: 'Analyse des risques',
  benchmark: 'Comparaison à un indice',
  portfolio: 'Risque du portefeuille',
  quality: 'Qualité des données',
} as const
type Kind = keyof typeof kinds
const charts = {
  volatility: { volatility: 'Volatilité' },
  risk: { volatility: 'Volatilité', drawdown: 'Repli' },
  benchmark: { volatility: 'Volatilité', performance: 'Performance en base 100' },
  portfolio: { performance: 'Performance en base 100', drawdown: 'Repli' },
  quality: { quality: 'Séances manquantes' },
} as const
const generic = {
  current: 'Volatilité actuelle',
  mean: 'Moyenne',
  median: 'Médiane',
  percentile: 'Percentile',
  difference_vs_mean_pp: 'Écart à la moyenne',
  regime: 'Régime',
}
const labels: Record<Kind, Record<string, string>> = {
  volatility: generic,
  risk: {
    ...generic,
    drawdown: 'Repli maximal',
    count: 'Observations',
    mean_return: 'Rendement log moyen',
    std: 'Écart-type',
    skew: 'Asymétrie',
    kurtosis_excess: 'Kurtosis',
    minimum: 'Rendement log minimal',
    maximum: 'Rendement log maximal',
  },
  benchmark: {
    current: 'Volatilité actuelle',
    percentile: 'Percentile',
    beta: 'Bêta',
    relative_volatility: 'Volatilité relative',
    return: 'Performance cumulée',
    drawdown: 'Repli maximal',
  },
  portfolio: {
    return: 'Performance cumulée',
    volatility: 'Volatilité',
    drawdown: 'Repli maximal',
    var_95: 'VaR',
    es_95: 'Expected Shortfall',
    sharpe: 'Sharpe',
    shock: 'Choc pondéré',
    contribution: 'Contribution',
  },
  quality: { rows: 'Lignes publiées', missing: 'Séances manquantes' },
}

type Request = {
  kind: Kind
  chart: string
  language: 'fr' | 'en'
  symbol: string
  start: string
  end: string
  window: VolatilityWindow
  reference_years: number
  regime_boundaries: RegimeBoundaries
  annualization_factor: number
  metrics: string[]
  benchmark?: string
  allocations?: { symbol: string; weight: number }[]
}
type Summary = {
  id: string
  title: string
  snapshot_id: string
  provider: string
  created_at: string
  methodology_version: string
  parameters: Request
}
type Report = Summary & {
  summary: string
  chart: { title: string } | null
  metrics: {
    key: string
    scope: string
    label: string
    value: number | string | null
    unit: string
  }[]
}
type Props = {
  initialKind: 'volatility' | 'risk'
  start: string
  end: string
  symbol: string
  window: VolatilityWindow
  referenceYears: number
  available: string[]
  initialBenchmark: string | null
  defaultLanguage: 'fr' | 'en'
  boundaries: RegimeBoundaries
  annualizationFactor: number
}

async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiUrl('/api/v1/reports' + path), init)
  if (!response.ok)
    throw new Error(
      response.status === 422 ? 'Vérifiez les paramètres du rapport.' : 'Rapport indisponible.',
    )
  return (await response.json()) as T
}

export function ReportBuilder({
  initialKind,
  start,
  end,
  symbol,
  window,
  referenceYears,
  available,
  initialBenchmark,
  defaultLanguage,
  boundaries,
  annualizationFactor,
}: Props) {
  const { t } = usePresentation()
  const { formatPercent, formatPercentile, dateLabel, numeric, timestamp } = usePresentation()
  function format(value: number | string | null, unit: string) {
    if (typeof value === 'string') return value
    if (unit === 'fraction') return formatPercent(value)
    if (unit === 'rank') return formatPercentile(value)
    return numeric(value) + (value !== null && unit === 'pp' ? ' pp' : '')
  }
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<Kind>(initialKind)
  const [chart, setChart] = useState(initialKind === 'risk' ? 'drawdown' : 'volatility')
  const [language, setLanguage] = useState(defaultLanguage)
  const [benchmark, setBenchmark] = useState(initialBenchmark ?? '')
  const [selection, setSelection] = useState(Object.keys(labels[initialKind]))
  const [weights, setWeights] = useState<Record<string, number>>({ 'ENR.DE': 50, 'S92.DE': 50 })
  const [id, setId] = useState('')
  const [limit, setLimit] = useState(30)
  const history = useQuery({
    queryKey: ['report-history', limit],
    queryFn: () => read<Summary[]>('?limit=' + limit),
  })
  const report = useQuery({
    queryKey: ['report', id],
    queryFn: () => read<Report>('/' + id),
    enabled: Boolean(id),
  })
  const generation = useMutation({
    mutationFn: (payload: Request) =>
      read<Report>('', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }),
    onSuccess: (value) => {
      queryClient.setQueryData(['report', value.id], value)
      setId(value.id)
      void queryClient.invalidateQueries({ queryKey: ['report-history'] })
    },
  })
  const benchmarks = available.filter((item) => item.startsWith('^'))
  const reference = benchmarks.includes(benchmark) ? benchmark : (benchmarks[0] ?? '')
  const allocations = available.flatMap((item) =>
    weights[item] > 0 ? [{ symbol: item, weight: weights[item] }] : [],
  )
  const total = allocations.reduce((sum, item) => sum + item.weight, 0)
  const canGenerate =
    Boolean(start && end && start <= end) &&
    selection.length > 0 &&
    !generation.isPending &&
    (kind !== 'benchmark' || Boolean(reference)) &&
    (kind !== 'portfolio' || Math.abs(total - 100) < 0.00001)
  const data = report.data
  const formats = [
    ['pdf', 'PDF'],
    ['csv', 'CSV'],
    ['xlsx', 'Excel'],
    ['json', 'JSON'],
    ...(data?.chart ? [['png', t('Graphique PNG')]] : []),
  ]

  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Composer un rapport')}</h2>
        <p className="analysis-note">
          {kind === 'quality'
            ? t('Couverture de l’instantané complet.')
            : t('{symbol} · {start} – {end} · {window} séances', {
                symbol,
                start: dateLabel(start),
                end: dateLabel(end),
                window,
              })}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (!canGenerate) return
            generation.mutate({
              kind,
              chart,
              language,
              symbol,
              start,
              end,
              window,
              reference_years: referenceYears,
              regime_boundaries: boundaries,
              annualization_factor: annualizationFactor,
              metrics: selection,
              ...(kind === 'benchmark' ? { benchmark: reference } : {}),
              ...(kind === 'portfolio' ? { allocations } : {}),
            })
          }}
        >
          <div className="operator-form">
            <div className="control-group">
              <label htmlFor="report-kind">{t('Type de rapport')}</label>
              <select
                id="report-kind"
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as Kind
                  setKind(next)
                  setSelection(Object.keys(labels[next]))
                  setChart(Object.keys(charts[next])[0])
                }}
              >
                {Object.entries(kinds).map(([key, title]) => (
                  <option key={key} value={key}>
                    {t(title)}
                  </option>
                ))}
              </select>
            </div>
            <div className="control-group">
              <label htmlFor="report-language">{t('Langue du rapport')}</label>
              <select
                id="report-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'fr' | 'en')}
              >
                <option value="fr">Français</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="control-group">
              <label htmlFor="report-chart">{t('Graphique')}</label>
              <select id="report-chart" value={chart} onChange={(e) => setChart(e.target.value)}>
                <option value="none">{t('Aucun')}</option>
                {Object.entries(charts[kind]).map(([key, title]) => (
                  <option key={key} value={key}>
                    {t(title)}
                  </option>
                ))}
              </select>
            </div>
            {kind === 'benchmark' && (
              <div className="control-group">
                <label htmlFor="report-benchmark">{t('Indice du rapport')}</label>
                <select
                  id="report-benchmark"
                  value={reference}
                  onChange={(e) => setBenchmark(e.target.value)}
                >
                  {benchmarks.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          {kind === 'portfolio' && (
            <div className="operator-form">
              {available.map((item) => (
                <div key={item} className="control-group">
                  <label htmlFor={`report-weight-${item}`}>{item} (%)</label>
                  <input
                    id={`report-weight-${item}`}
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={weights[item] ?? 0}
                    onChange={(e) =>
                      setWeights((current) => ({ ...current, [item]: Number(e.target.value) }))
                    }
                  />
                </div>
              ))}
              <span className="analysis-note">
                {t('Total :') + ' '}
                {formatPercent(total / 100)}
              </span>
            </div>
          )}
          <fieldset className="report-indicators">
            <legend>{t('Indicateurs')}</legend>
            <div className="regime-scale">
              {Object.entries(labels[kind]).map(([key, title]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={selection.includes(key)}
                    onChange={(event) =>
                      setSelection(
                        event.target.checked
                          ? [...selection, key]
                          : selection.filter((item) => item !== key),
                      )
                    }
                  />{' '}
                  {t(title)}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="retry-button" disabled={!canGenerate}>
            {t('Générer le rapport')}
          </button>
        </form>
        {generation.isError && <p role="alert">{t(generation.error.message)}</p>}
      </article>
      {report.isError && <p role="alert">{t('Ce rapport est indisponible.')}</p>}
      {data && (
        <article className="panel">
          <h2>{data.title}</h2>
          <p className="analysis-note">{data.summary}</p>
          <p className="analysis-note">
            {data.provider} · {data.snapshot_id.slice(0, 10)} · {data.methodology_version}
          </p>
          {data.parameters.kind !== 'quality' && (
            <p className="analysis-note">
              {dateLabel(data.parameters.start)} – {dateLabel(data.parameters.end)}
            </p>
          )}
          <div className="operator-form" aria-label={t('Formats d’export')}>
            {formats.map(([extension, label]) => (
              <a
                key={extension}
                className="retry-button pipeline-export"
                href={apiUrl(`/api/v1/reports/${data.id}/export/${extension}`)}
              >
                {t(label)}
              </a>
            ))}
          </div>
          {data.chart && (
            <img
              className="report-chart"
              src={apiUrl(`/api/v1/reports/${data.id}/chart`)}
              alt={data.chart.title}
              loading="lazy"
            />
          )}
          <div className="table-scroll">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">Instrument</th>
                  <th scope="col">{t('Indicateur')}</th>
                  <th scope="col">{t('Valeur')}</th>
                </tr>
              </thead>
              <tbody>
                {data.metrics.map((item) => (
                  <tr key={item.key + item.scope}>
                    <th scope="row">{item.scope}</th>
                    <td>{item.label}</td>
                    <td>{format(item.value, item.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
      <article className="panel">
        <h2>{t('Historique des rapports')}</h2>
        {history.isError && <p role="alert">{t('Historique des rapports indisponible.')}</p>}
        {history.isSuccess && !history.data.length && (
          <p className="analysis-note">{t('Aucun rapport enregistré.')}</p>
        )}
        {Boolean(history.data?.length) && (
          <div className="table-scroll">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">{t('Rapport')}</th>
                  <th scope="col">{t('Créé le')}</th>
                  <th scope="col">{t('Période')}</th>
                  <th scope="col">Source</th>
                  <th scope="col">{t('Méthode')}</th>
                </tr>
              </thead>
              <tbody>
                {history.data?.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <button className="run-link" type="button" onClick={() => setId(row.id)}>
                        {row.title} · {row.parameters.symbol}
                      </button>
                    </th>
                    <td>{timestamp(row.created_at)}</td>
                    <td>
                      {row.parameters.kind === 'quality'
                        ? t('Instantané complet')
                        : `${dateLabel(row.parameters.start)} – ${dateLabel(row.parameters.end)}`}
                    </td>
                    <td>{row.provider}</td>
                    <td>{row.methodology_version}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {limit === 30 && history.data?.length === 30 && (
          <button type="button" className="run-link" onClick={() => setLimit(100)}>
            {t('Afficher 100 rapports')}
          </button>
        )}
      </article>
    </section>
  )
}
