import { usePresentation } from './presentation'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { AssetCurves, PriceChart, RiskReturnScatter } from './Charts'
import type { Point, VolatilityWindow } from './types'

const instruments = {
  'ENR.DE': 'Siemens Energy',
  'S92.DE': 'SMA Solar Technology',
  '^GDAXI': 'DAX',
  '^STOXX': 'STOXX Europe 600',
}
type Symbol = keyof typeof instruments
type Context = { start: string; end: string; snapshotId: string }
type Sample = { effective_start: string | null; effective_end: string | null; sessions: number }
type Risk = {
  return: number | null
  volatility: number | null
  drawdown: number | null
  sharpe: number | null
  var_95: number | null
  es_95: number | null
}
type Matrix = Record<string, Record<string, number | null>>
type Exposures = Record<'market' | 'sector' | 'currency', Record<string, number>>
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

async function read<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  if (!response.ok) throw new Error('Calcul indisponible')
  return (await response.json()) as T
}

function SamplePeriod({ sample }: { sample: Sample }) {
  const { t } = usePresentation()
  const { dateLabel } = usePresentation()
  return (
    <p className="analysis-note">
      {sample.sessions
        ? t('{count} séances communes · {start} – {end}', {
            count: sample.sessions,
            start: dateLabel(sample.effective_start),
            end: dateLabel(sample.effective_end),
          })
        : t('Aucun bloc de rendements commun disponible pour ces paramètres.')}
    </p>
  )
}

function Correlation({ matrix }: { matrix: Matrix }) {
  const { numeric } = usePresentation()
  const symbols = Object.keys(matrix)
  return (
    <div className="table-scroll">
      <table className="desk-table">
        <thead>
          <tr>
            <th scope="col">Instrument</th>
            {symbols.map((symbol) => (
              <th scope="col" key={symbol}>
                {symbol}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {symbols.map((symbol) => (
            <tr key={symbol}>
              <th scope="row">{symbol}</th>
              {symbols.map((other) => (
                <td key={other}>{numeric(matrix[symbol][other])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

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

export function availableAssets(indices: readonly string[], provider: string): Symbol[] {
  return [
    'ENR.DE',
    'S92.DE',
    ...(provider === 'synthetic_fixture'
      ? []
      : indices.filter((id) => id === '^GDAXI' || id === '^STOXX')),
  ] as Symbol[]
}
