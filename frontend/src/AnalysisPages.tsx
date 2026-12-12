import { usePresentation } from './presentation'
import { useState, type ReactNode } from 'react'
import {
  AssetCurves,
  PriceChart,
  VolatilityChart,
  DistributionChart,
  VolatilityCone,
} from './Charts'
import { drawdownEpisodes, drawdowns } from './risk'
import type { AnalyticsResponse } from './types'

const regimes: Record<string, string> = {
  very_low: 'Très faible',
  low: 'Faible',
  typical: 'Habituel',
  elevated: 'Élevé',
  exceptional: 'Exceptionnel',
}
export function regimeText(regime: string | null | undefined) {
  return (regime && regimes[regime]) || 'Indisponible'
}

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

const estimatorDescriptions = {
  rolling: ['Clôture à clôture', 'Écart-type des rendements logarithmiques sur la fenêtre.'],
  ewma: ['EWMA', 'Variance pondérée, λ = 0,94. La série est réinitialisée après une lacune.'],
  parkinson: ['Parkinson', 'Utilise le rapport haut/bas. Ne mesure pas les sauts d’ouverture.'],
  garman_klass: [
    'Garman–Klass',
    'Combine OHLC intrajournalier. Ne mesure pas les sauts d’ouverture.',
  ],
} as const

export function RiskAnalysisPanel({
  data,
  reportLink,
}: {
  data: AnalyticsResponse
  reportLink: ReactNode
}) {
  const { t, formatPercent, dateLabel, numeric } = usePresentation()
  const [method, setMethod] = useState<keyof typeof estimatorDescriptions>('ewma')
  const [returnMode, setReturnMode] = useState<'simple' | 'log'>('simple')
  const details = data.details
  if (!details) return null
  const series = method === 'rolling' ? data.volatility_series : (details.estimators[method] ?? [])
  const daily = data.return_series ?? []
  const returns = daily.flatMap(({ value }) => (value === null ? [] : [value]))
  const statistics = details.return_statistics
  const decline = drawdowns(data.price_series)
  const episodes = drawdownEpisodes(data.price_series)
  return (
    <section className="page-stack">
      <article className="panel">
        <div className="report-heading">
          <h2>{t('Estimateurs de volatilité')}</h2>
          <div className="control-group">
            <label htmlFor="risk-method">{t('Méthode')}</label>
            <select
              id="risk-method"
              value={method}
              onChange={(event) => setMethod(event.target.value as typeof method)}
            >
              {Object.entries(estimatorDescriptions).map(([key, [label]]) => (
                <option key={key} value={key}>
                  {t(label)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="analysis-note">
          {t(estimatorDescriptions[method][1])}
          {' ' + t('Annualisation sur') + ' '}
          {data.metadata.annualization_factor} {t('séances.')}
        </p>
        <VolatilityChart series={series} median={null} quantiles={null} />
      </article>
      <article className="panel">
        <h2>{t('Cône de volatilité')}</h2>
        <VolatilityCone profiles={details.cone} />
        <table className="desk-table">
          <thead>
            <tr>
              <th scope="col">{t('Fenêtre')}</th>
              <th scope="col">Min.</th>
              <th scope="col">P10</th>
              <th scope="col">{t('Médiane')}</th>
              <th scope="col">P90</th>
              <th scope="col">Max.</th>
              <th scope="col">{t('Actuel')}</th>
            </tr>
          </thead>
          <tbody>
            {details.cone.map((profile) => (
              <tr key={profile.window}>
                <th scope="row">{profile.window}</th>
                <td>{formatPercent(profile.minimum)}</td>
                <td>{formatPercent(profile.quantiles?.q10 ?? null)}</td>
                <td>{formatPercent(profile.quantiles?.q50 ?? null)}</td>
                <td>{formatPercent(profile.quantiles?.q90 ?? null)}</td>
                <td>{formatPercent(profile.maximum)}</td>
                <td>{formatPercent(profile.current)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
      <article className="panel">
        <div className="report-heading">
          <h2>{t('Rendements journaliers')}</h2>
          <div className="control-group">
            <label htmlFor="daily-return-mode">{t('Type de rendement')}</label>
            <select
              id="daily-return-mode"
              value={returnMode}
              onChange={(event) => setReturnMode(event.target.value === 'log' ? 'log' : 'simple')}
            >
              <option value="simple">{t('Simple')}</option>
              <option value="log">{t('Logarithmique')}</option>
            </select>
          </div>
        </div>
        <AssetCurves
          label={t(returnMode === 'log' ? 'Rendement logarithmique (%)' : 'Rendement simple (%)')}
          data={[
            {
              name: data.symbol,
              points: daily.map(({ date, value }) => ({
                date,
                value:
                  value == null ? null : (returnMode === 'log' ? value : Math.expm1(value)) * 100,
              })),
            },
          ]}
        />
      </article>
      <article className="panel">
        <div className="report-heading">
          <h2>{t('Synthèse statistique')}</h2>
          {reportLink}
        </div>
        <h3>{t('Rendements logarithmiques journaliers')}</h3>
        <DistributionChart
          values={returns}
          current={null}
          axisLabel={t('Rendement logarithmique (%)')}
        />
        <dl className="instrument-facts">
          <div>
            <dt>Observations</dt>
            <dd>{statistics.count ?? '—'}</dd>
          </div>
          <div>
            <dt>{t('Moyenne')}</dt>
            <dd>{formatPercent(statistics.mean ?? null)}</dd>
          </div>
          <div>
            <dt>{t('Écart-type')}</dt>
            <dd>{formatPercent(statistics.std ?? null)}</dd>
          </div>
          <div>
            <dt>{t('Asymétrie')}</dt>
            <dd>{numeric(statistics.skew)}</dd>
          </div>
          <div>
            <dt>{t('Excès de kurtosis')}</dt>
            <dd>{numeric(statistics.kurtosis_excess)}</dd>
          </div>
          <div>
            <dt>{t('Extrêmes')}</dt>
            <dd>
              {formatPercent(statistics.minimum ?? null)} /{' '}
              {formatPercent(statistics.maximum ?? null)}
            </dd>
          </div>
        </dl>
      </article>
      <article className="panel">
        <h2>{t('Repli maximal sur la période')}</h2>
        <PriceChart
          series={data.price_series}
          drawdown={decline.series}
          currency={data.metadata.currency}
        />
        <div
          className="table-scroll regime-events"
          tabIndex={0}
          aria-label={t('Épisodes de repli')}
        >
          <table className="desk-table">
            <thead>
              <tr>
                <th scope="col">{t('Sommet')}</th>
                <th scope="col">{t('Creux')}</th>
                <th scope="col">{t('Repli')}</th>
                <th scope="col">{t('Baisse (jours)')}</th>
                <th scope="col">{t('Retour au sommet')}</th>
                <th scope="col">{t('Récupération (jours)')}</th>
              </tr>
            </thead>
            <tbody>
              {!episodes.length && (
                <tr>
                  <td colSpan={6}>{t('Aucun repli sur la période.')}</td>
                </tr>
              )}
              {episodes.map((episode) => (
                <tr key={episode.peak}>
                  <th scope="row">{dateLabel(episode.peak)}</th>
                  <td>{dateLabel(episode.trough)}</td>
                  <td>{formatPercent(episode.loss)}</td>
                  <td>{numeric(episode.declineDays)}</td>
                  <td>{episode.recovered ? dateLabel(episode.recovered) : t('En cours')}</td>
                  <td>{numeric(episode.recoveryDays)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}

export function MethodologyPage() {
  const { t } = usePresentation()
  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Mesures financières')}</h2>
        <dl className="method-definitions">
          <div>
            <dt>{t('Rendement quotidien')}</dt>
            <dd>
              {t(
                'rₜ = ln(Pₜ / Pₜ₋₁), où P est la clôture ajustée. Un jour de bourse manquant invalide les rendements adjacents.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Volatilité réalisée')}</dt>
            <dd>
              {t(
                'Écart-type corrigé des n rendements de la fenêtre, multiplié par la racine du nombre de séances par an (252 par défaut). Les fenêtres incomplètes restent indisponibles.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Percentile et score Z')}</dt>
            <dd>
              {t(
                'Le percentile attribue un demi-rang aux égalités. Le score Z divise l’écart à la moyenne par l’écart-type historique. La référence exclut la séance évaluée.',
              )}
            </dd>
          </div>
          <div>
            <dt>EWMA</dt>
            <dd>
              {t(
                'σ²ₜ = 0,94 × σ²ₜ₋₁ + 0,06 × rₜ². Initialisation par la moyenne des carrés sur la fenêtre, puis annualisation selon le nombre de séances par an.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Parkinson et Garman–Klass')}</dt>
            <dd>
              {t(
                'Parkinson moyenne ln(H/L)² / (4 ln 2). Garman–Klass moyenne ½ ln(H/L)² − (2 ln 2 − 1) ln(C/O)². Les racines des variances annualisées ignorent les sauts entre séances.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Repli')}</dt>
            <dd>
              {t(
                'Clôture ajustée divisée par son sommet courant sur la période affichée, moins un. Le repli maximal est le minimum de cette série.',
              )}
            </dd>
          </div>
        </dl>
      </article>
      <article className="panel">
        <h2>{t('Seuils et limites')}</h2>
        <p className="analysis-note">
          {t(
            'Par défaut, très faible sous P10, faible de P10 à P25 exclu, habituel de P25 à P75 exclu, élevé de P75 à P90 exclu, exceptionnel à partir de P90.',
          )}
        </p>
        <p className="analysis-note">
          {t(
            'Les seuils sont descriptifs. Les fenêtres se recouvrent, et la volatilité passée ne prédit pas la volatilité future. Les observations peuvent être incomplètes ou retardées.',
          )}
        </p>
      </article>
      <article className="panel">
        <h2>{t('Sources et architecture')}</h2>
        <p className="analysis-note">
          {t(
            'Yahoo Finance via yfinance. Les séries synthétiques de démonstration sont identifiées dans l’interface. Les indices sont échantillonnés sur les séances Xetra pour les comparaisons.',
          )}
        </p>
        <p className="analysis-note">
          {t(
            'Extraction → Parquet bronze → normalisation et contrôle Pandera → Parquet silver → calculs gold → DuckDB → FastAPI.',
          )}
        </p>
        <a href="/api/v1/openapi.json">{t('Schéma de l’API')}</a>
      </article>
    </section>
  )
}
