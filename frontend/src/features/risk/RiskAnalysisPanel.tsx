import { useState, type ReactNode } from 'react'
import {
  AssetCurves,
  PriceChart,
  VolatilityChart,
  DistributionChart,
  VolatilityCone,
} from '../../components/Charts'
import { drawdownEpisodes, drawdowns } from '../../domain/risk'
import type { AnalyticsResponse } from '../../domain/types'
import { usePresentation } from '../../i18n/presentation'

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
