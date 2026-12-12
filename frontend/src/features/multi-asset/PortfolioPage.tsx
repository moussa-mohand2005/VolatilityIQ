import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { PriceChart } from '../../components/Charts'
import type { Point } from '../../domain/types'
import { usePresentation } from '../../i18n/presentation'
import { Correlation, SamplePeriod } from './MarketSample'
import {
  instruments,
  read,
  type Context,
  type Matrix,
  type Risk,
  type Sample,
  type Symbol,
} from './marketAnalysis'

type Exposures = Record<'market' | 'sector' | 'currency', Record<string, number>>
type Position = { symbol: Symbol; weight: number; shock: number }
type Portfolio = Sample & {
  risk: Risk
  shock: number
  series: Point[]
  drawdown: Point[]
  correlation: Matrix
  exposures?: Exposures
  constituents: (Position & {
    name: string
    asset_type: string
    currency: string
    market?: string
    sector?: string | null
    risk_contribution: number | null
  })[]
}

const defaultPositions: Position[] = [
  { symbol: 'ENR.DE', weight: 50, shock: 0 },
  { symbol: 'S92.DE', weight: 50, shock: 0 },
]

const exposureNames: Record<string, string> = {
  DE: 'Allemagne',
  EUROPE: 'Europe',
  industrials: 'Industrie',
  broad_index: 'Indices multisectoriels',
}
const exposureFields = [
  ['market', 'Marché de référence'],
  ['sector', 'Secteur'],
  ['currency', 'Devise des séries'],
] as const

function AllocationBreakdown({ exposures }: { exposures: Exposures }) {
  const { t, formatPercent } = usePresentation()
  return (
    <div className="portfolio-exposures">
      {exposureFields.map(([field, title]) => (
        <section key={field} aria-label={t(title)}>
          <h3>{t(title)}</h3>
          {Object.entries(exposures[field])
            .sort(([, left], [, right]) => right - left)
            .map(([group, weight]) => {
              const label = t(exposureNames[group] ?? group)
              return (
                <div key={group} className="portfolio-exposure-row">
                  <span>{label}</span>
                  <strong>{formatPercent(weight / 100)}</strong>
                  <meter min={0} max={100} value={weight} aria-label={label} />
                </div>
              )
            })}
        </section>
      ))}
    </div>
  )
}

export function MultiAssetPortfolio({
  start,
  end,
  snapshotId,
  available,
  annualizationFactor,
}: Context & { available: Symbol[]; annualizationFactor: number }) {
  const { t } = usePresentation()
  const { formatPercent, numeric } = usePresentation()
  const [draft, setDraft] = useState(defaultPositions)
  const [positions, setPositions] = useState(defaultPositions)
  const total = draft.reduce((sum, position) => sum + position.weight, 0)
  const valid = Math.abs(total - 100) <= 0.00001 && draft.every(({ weight }) => weight > 0)
  const query = useQuery({
    queryKey: ['portfolio-simulation', snapshotId, start, end, positions, annualizationFactor],
    queryFn: () =>
      read<Portfolio>('/api/v1/portfolio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          start,
          end,
          allocations: positions,
          annualization_factor: annualizationFactor,
        }),
      }),
  })
  const result = query.data
  function change(symbol: Symbol, field: 'weight' | 'shock', number: number) {
    setDraft((current) =>
      current.map((position) =>
        position.symbol === symbol ? { ...position, [field]: number } : position,
      ),
    )
  }
  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Simulation de portefeuille')}</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (valid) setPositions(draft)
          }}
        >
          <div className="table-scroll">
            <table className="desk-table">
              <thead>
                <tr>
                  <th scope="col">Instrument</th>
                  <th scope="col">{t('Poids (%)')}</th>
                  <th scope="col">{t('Choc (%)')}</th>
                </tr>
              </thead>
              <tbody>
                {available.map((symbol) => {
                  const position = draft.find((item) => item.symbol === symbol)
                  return (
                    <tr key={symbol}>
                      <th scope="row">
                        <label>
                          <input
                            type="checkbox"
                            checked={Boolean(position)}
                            onChange={(event) =>
                              setDraft(
                                event.target.checked
                                  ? [...draft, { symbol, weight: 1, shock: 0 }]
                                  : draft.filter((item) => item.symbol !== symbol),
                              )
                            }
                          />{' '}
                          {instruments[symbol]}
                        </label>
                      </th>
                      <td>
                        {position ? (
                          <input
                            aria-label={t('Poids {symbol}', { symbol })}
                            type="number"
                            min="0.01"
                            max="100"
                            step="0.01"
                            required
                            value={position.weight}
                            onChange={(event) =>
                              change(symbol, 'weight', Number(event.target.value))
                            }
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {position ? (
                          <input
                            aria-label={t('Choc {symbol}', { symbol })}
                            type="number"
                            min="-100"
                            max="100"
                            step="0.1"
                            required
                            value={position.shock}
                            onChange={(event) =>
                              change(symbol, 'shock', Number(event.target.value))
                            }
                          />
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="operator-form">
            <button className="retry-button" type="submit" disabled={!valid}>
              {t('Simuler l’allocation')}
            </button>
            <span className="analysis-note">
              {t('Poids total') + ' '}
              {numeric(total)} % · {valid ? 'valide' : t('100 % requis')}
            </span>
          </div>
        </form>
        {query.isPending && <p role="status">{t('Calcul du portefeuille…')}</p>}
        {query.isError && <p role="alert">{t('Simulation indisponible.')}</p>}
        {result && <SamplePeriod sample={result} />}
      </article>
      {result && (
        <>
          <article className="panel">
            <h2>{t('Performance et risque')}</h2>
            <div className="portfolio-metrics">
              <div>
                Performance<strong>{formatPercent(result.risk.return)}</strong>
              </div>
              <div>
                {t('Volatilité')}
                <strong>{formatPercent(result.risk.volatility)}</strong>
              </div>
              <div>
                {t('Repli maximal')}
                <strong>{formatPercent(result.risk.drawdown)}</strong>
              </div>
              <div>
                VaR 95 %<strong>{formatPercent(result.risk.var_95)}</strong>
              </div>
              <div>
                ES 95 %<strong>{formatPercent(result.risk.es_95)}</strong>
              </div>
              <div>
                Sharpe<strong>{numeric(result.risk.sharpe)}</strong>
              </div>
              <div>
                {t('Choc instantané')}
                <strong>{formatPercent(result.shock)}</strong>
              </div>
            </div>
            {result.series.length > 0 && (
              <PriceChart series={result.series} drawdown={result.drawdown} currency="base 100" />
            )}
            <p className="analysis-note">
              {t(
                'Rééquilibrage quotidien, sans frais. VaR et ES journaliers, exprimés en perte. Sharpe annualisé avec taux sans risque de 0 %.',
              )}
            </p>
          </article>
          <article className="panel">
            <h2>{t('Allocation et contribution à la volatilité')}</h2>
            {result.exposures && <AllocationBreakdown exposures={result.exposures} />}
            <div className="table-scroll">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">Instrument</th>
                    <th scope="col">{t('Classe')}</th>
                    <th scope="col">{t('Marché de référence')}</th>
                    <th scope="col">{t('Secteur')}</th>
                    <th scope="col">{t('Devise')}</th>
                    <th scope="col">{t('Poids')}</th>
                    <th scope="col">Contribution</th>
                  </tr>
                </thead>
                <tbody>
                  {result.constituents.map((item) => (
                    <tr key={item.symbol}>
                      <th scope="row">{item.name}</th>
                      <td>{t(item.asset_type === 'equity' ? 'Action cotée' : 'Indice')}</td>
                      <td>{item.market ? t(exposureNames[item.market] ?? item.market) : '—'}</td>
                      <td>{item.sector ? t(exposureNames[item.sector] ?? item.sector) : '—'}</td>
                      <td>{item.currency}</td>
                      <td>{numeric(item.weight)} %</td>
                      <td>{formatPercent(item.risk_contribution)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          <article className="panel">
            <h2>Diversification</h2>
            <Correlation matrix={result.correlation} />
          </article>
        </>
      )}
    </section>
  )
}
