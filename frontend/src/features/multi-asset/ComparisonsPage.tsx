import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { AssetCurves, RiskReturnScatter } from '../../components/Charts'
import type { Point, VolatilityWindow } from '../../domain/types'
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

type Asset = {
  symbol: Symbol
  name: string
  risk: Risk
  window_volatility: number | null
  percentile: number | null
  beta: number | null
  relative_volatility: number | null
  performance: Point[]
  volatility_series: Point[]
  rolling_correlation: Point[]
}
type Comparison = Sample & { rows: Asset[]; correlation: Matrix }

type Metric = 'return' | 'window_volatility' | 'drawdown' | 'beta' | 'sharpe' | 'percentile'
const metrics: {
  key: Metric
  label: string
  format: 'formatPercent' | 'numeric' | 'formatPercentile'
}[] = [
  { key: 'return', label: 'Performance', format: 'formatPercent' },
  { key: 'window_volatility', label: 'Volatilité', format: 'formatPercent' },
  { key: 'beta', label: 'Bêta', format: 'numeric' },
  { key: 'drawdown', label: 'Repli maximal', format: 'formatPercent' },
  { key: 'sharpe', label: 'Sharpe', format: 'numeric' },
  { key: 'percentile', label: 'Percentile', format: 'formatPercentile' },
]
function metric(asset: Asset, key: Metric) {
  if (key === 'return' || key === 'drawdown' || key === 'sharpe') return asset.risk[key]
  return asset[key]
}

export function MultiAssetComparison({
  start,
  end,
  snapshotId,
  window,
  referenceYears,
  available,
  initialBenchmark,
  annualizationFactor,
}: Context & {
  window: VolatilityWindow
  referenceYears: number
  available: Symbol[]
  initialBenchmark: Symbol | null
  annualizationFactor: number
}) {
  const { t } = usePresentation()
  const display = usePresentation()
  const { numeric } = display
  const [selection, setSelection] = useState<Symbol[]>([
    'ENR.DE',
    'S92.DE',
    ...(initialBenchmark ? [initialBenchmark] : []),
  ])
  const [benchmark, setBenchmark] = useState<Symbol | ''>(initialBenchmark ?? '')
  const [sort, setSort] = useState<Metric>('return')
  const selected = selection.filter((symbol) => available.includes(symbol))
  const reference = selected.includes(benchmark as Symbol) ? benchmark : ''
  const query = useQuery({
    queryKey: [
      'asset-comparison',
      snapshotId,
      start,
      end,
      selected,
      reference,
      window,
      referenceYears,
      annualizationFactor,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        start,
        end,
        window: String(window),
        reference_years: String(referenceYears),
        annualization_factor: String(annualizationFactor),
      })
      selected.forEach((symbol) => params.append('symbols', symbol))
      if (reference) params.set('benchmark', reference)
      return read<Comparison>('/api/v1/comparisons?' + params)
    },
    enabled: selected.length >= 2,
  })
  const data = query.data
  const rows = [...(data?.rows ?? [])].sort(
    (left, right) => (metric(right, sort) ?? -Infinity) - (metric(left, sort) ?? -Infinity),
  )
  const curves = (
    key: 'performance' | 'volatility_series' | 'rolling_correlation',
    multiplier = 1,
  ) =>
    (data?.rows ?? []).map((asset) => ({
      name: asset.symbol,
      points: asset[key].map(({ date, value }) => ({
        date,
        value: value === null ? null : value * multiplier,
      })),
    }))
  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Comparer les instruments')}</h2>
        <div className="regime-scale">
          {available.map((symbol) => (
            <label key={symbol}>
              <input
                type="checkbox"
                checked={selected.includes(symbol)}
                onChange={(event) =>
                  setSelection(
                    event.target.checked
                      ? [...selected, symbol]
                      : selected.filter((item) => item !== symbol),
                  )
                }
              />{' '}
              {instruments[symbol]}
            </label>
          ))}
        </div>
        <div className="operator-form control-group">
          <label htmlFor="comparison-reference">{t('Référence du bêta')}</label>
          <select
            id="comparison-reference"
            value={reference}
            onChange={(event) => setBenchmark(event.target.value as Symbol | '')}
          >
            <option value="">{t('Aucune')}</option>
            {selected.map((symbol) => (
              <option key={symbol} value={symbol}>
                {instruments[symbol]}
              </option>
            ))}
          </select>
        </div>
        {selected.length < 2 ? (
          <p>{t('Sélectionnez au moins deux instruments.')}</p>
        ) : query.isPending ? (
          <p role="status">{t('Chargement de la comparaison…')}</p>
        ) : null}
        {query.isError && <p role="alert">{t('Comparaison indisponible.')}</p>}
        {data && <SamplePeriod sample={data} />}
      </article>
      {data && (
        <>
          <article className="panel">
            <h2>{t('Tableau comparatif')}</h2>
            <div className="table-scroll">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">Instrument</th>
                    {metrics.map(({ key, label }) => (
                      <th scope="col" key={key} aria-sort={key === sort ? 'descending' : 'none'}>
                        <button type="button" className="run-link" onClick={() => setSort(key)}>
                          {t(label)}
                        </button>
                      </th>
                    ))}
                    <th scope="col">{t('Vol. / Référence')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((asset) => (
                    <tr key={asset.symbol}>
                      <th scope="row">{asset.symbol}</th>
                      {metrics.map(({ key, format }) => (
                        <td key={key}>{display[format](metric(asset, key))}</td>
                      ))}
                      <td>{numeric(asset.relative_volatility)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
          {data.sessions > 0 && (
            <>
              <div className="chart-grid">
                <article className="panel">
                  <h2>{t('Performance en base 100')}</h2>
                  <AssetCurves data={curves('performance')} label="Base 100" />
                </article>
                <article className="panel">
                  <h2>{t('Risque et performance')}</h2>
                  <RiskReturnScatter
                    assets={rows.flatMap((asset) =>
                      asset.risk.volatility === null || asset.risk.return === null
                        ? []
                        : [
                            {
                              name: asset.symbol,
                              risk: asset.risk.volatility,
                              performance: asset.risk.return,
                            },
                          ],
                    )}
                  />
                </article>
              </div>
              <article className="panel">
                <h2>{t('Volatilité glissante')}</h2>
                <AssetCurves data={curves('volatility_series', 100)} label={t('Annualisée (%)')} />
              </article>
              <article className="panel">
                <h2>{t('Corrélations des rendements')}</h2>
                <Correlation matrix={data.correlation} />
              </article>
              {reference && (
                <article className="panel">
                  <h2>
                    {t('Corrélations glissantes face à') + ' '}
                    {reference}
                  </h2>
                  <AssetCurves data={curves('rolling_correlation')} label={t('Corrélation')} />
                </article>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
