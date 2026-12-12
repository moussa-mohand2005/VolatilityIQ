import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  ChartNoAxesCombined,
  Database,
  Info,
  RefreshCcw,
  Search,
  Settings,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { fetchAnalytics, fetchInstruments, fetchStatus } from '../api/client'
import { DistributionChart, PriceChart, VolatilityChart } from '../components/Charts'
import { drawdowns, historicalZScore } from '../domain/risk'
import { WINDOWS, type VolatilityWindow } from '../domain/types'
import { BenchmarksTable } from '../features/dashboard/BenchmarksTable'
import { DataOperationsPage } from '../features/data-operations/DataOperations'
import { MethodologyPage } from '../features/methodology/MethodologyPage'
import { MultiAssetComparison } from '../features/multi-asset/ComparisonsPage'
import { MultiAssetPortfolio } from '../features/multi-asset/PortfolioPage'
import { availableAssets } from '../features/multi-asset/marketAnalysis'
import { RegimeHistory } from '../features/regimes/RegimeHistory'
import { RegimeMonitor } from '../features/regimes/RegimeMonitor'
import { regimeText } from '../features/regimes/regimeText'
import { ReportBuilder } from '../features/reports/ReportBuilder'
import { RiskAnalysisPanel } from '../features/risk/RiskAnalysisPanel'
import { SettingsPage, usePreferences } from '../features/settings/Settings'
import { createPresentation, PresentationContext, usePresentation } from '../i18n/presentation'
import { pages, useWorkspacePage } from './workspace'

function monthsBefore(value: string, months: number): string {
  const date = new Date(value + 'T12:00:00Z')
  const day = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - months)
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()
  date.setUTCDate(Math.min(day, lastDay))
  return date.toISOString().slice(0, 10)
}

export default function App() {
  const state = usePreferences()
  const { language, numberLocale, dateFormat } = state.preferences
  const presentation = useMemo(
    () => createPresentation(language, numberLocale, dateFormat),
    [language, numberLocale, dateFormat],
  )
  return (
    <PresentationContext.Provider value={presentation}>
      <Workspace {...state} />
    </PresentationContext.Provider>
  )
}

function Workspace({ preferences, setPreferences }: ReturnType<typeof usePreferences>) {
  const { t } = usePresentation()
  const { formatPercent, formatPercentagePoints, formatPercentile, dateLabel, numeric } =
    usePresentation()
  const { path, search: routeSearch, navigate } = useWorkspacePage()
  const reportKind = new URLSearchParams(routeSearch).get('kind') === 'risk' ? 'risk' : 'volatility'
  const dashboard = path === '/dashboard'
  const riskAnalysis = path === '/risk-analysis'
  const comparisons = path === '/comparisons'
  const [search, setSearch] = useState('')
  const queryClient = useQueryClient()
  const [symbol, setSymbol] = useState(preferences.symbol)
  const [horizon, setHorizon] = useState(preferences.horizon)
  const [window, setWindow] = useState<VolatilityWindow>(preferences.window)
  const [asOf, setAsOf] = useState('')
  const [customStart, setCustomStart] = useState('')
  const [benchmark, setBenchmark] = useState(preferences.benchmark)
  const [referenceYears, setReferenceYears] = useState(preferences.referenceYears)
  const statusQuery = useQuery({
    queryKey: ['status'],
    queryFn: fetchStatus,
    refetchInterval: path === '/regimes' ? 60_000 : false,
  })
  const instrumentsQuery = useQuery({ queryKey: ['instruments'], queryFn: fetchInstruments })
  const end = asOf || statusQuery.data?.as_of || ''
  const start = end
    ? horizon
      ? monthsBefore(end, horizon)
      : customStart || monthsBefore(end, 12)
    : ''
  const invalidDates = Boolean(
    end && (start > end || (statusQuery.data && end > statusQuery.data.as_of)),
  )
  const needsAnalytics =
    path !== '/methodology' && path !== '/settings' && path !== '/data-operations'
  const canAnalyze = Boolean(
    start && !invalidDates && needsAnalytics && path !== '/reports' && !comparisons,
  )
  const fetchWindow = (requestedSymbol: string, sessions: VolatilityWindow, detail = false) =>
    fetchAnalytics(
      requestedSymbol,
      start,
      sessions,
      referenceYears,
      end,
      detail,
      preferences.boundaries,
      preferences.annualizationFactor,
    )
  const queryFor = (requestedSymbol: string, sessions: VolatilityWindow, detail = false) =>
    [
      'analytics',
      statusQuery.data?.snapshot_id,
      requestedSymbol,
      start,
      sessions,
      referenceYears,
      end,
      detail,
      preferences.boundaries,
      preferences.annualizationFactor,
    ] as const
  const analyticsQuery = useQuery({
    queryKey: queryFor(symbol, window, riskAnalysis),
    queryFn: () => fetchWindow(symbol, window, riskAnalysis),
    enabled: canAnalyze,
  })
  const instruments = instrumentsQuery.data ?? []
  const activeInstrument = instruments.find((instrument) => instrument.symbol === symbol)
  const monitorWindows = WINDOWS
  const alternateWindow = window === 20 ? 60 : 20
  const alternate = useQuery({
    queryKey: queryFor(symbol, alternateWindow),
    queryFn: () => fetchWindow(symbol, alternateWindow),
    enabled: Boolean(canAnalyze && dashboard),
  })
  const monitor = useQueries({
    queries: monitorWindows.map((sessions) => ({
      queryKey: queryFor(symbol, sessions),
      queryFn: () => fetchWindow(symbol, sessions),
      enabled: Boolean(canAnalyze && path === '/regimes'),
    })),
  })
  const failed =
    statusQuery.isError || (!comparisons && (instrumentsQuery.isError || analyticsQuery.isError))
  const loading =
    needsAnalytics &&
    path !== '/reports' &&
    !invalidDates &&
    !failed &&
    (statusQuery.isPending ||
      (!comparisons && (instrumentsQuery.isPending || analyticsQuery.isPending)))
  const data = analyticsQuery.data
  const dailyReturn = data?.return_series?.at(-1)?.value
  const status = statusQuery.data
  const synthetic = status?.provider === 'synthetic_fixture'
  const activeName = activeInstrument?.name ?? symbol
  const available = availableAssets(
    status?.available_symbols ??
      data?.benchmarks?.filter((item) => item.volatility !== null).map((item) => item.symbol) ??
      [],
    status?.provider ?? '',
  )
  const initialBenchmark =
    available.find((id) => id === (benchmark === 'all' ? '^GDAXI' : benchmark)) ?? null
  const pageTitle = pages.find((page) => page.path === path)?.label

  const drawdown = drawdowns(data?.price_series ?? [])
  const alternative =
    alternate.data &&
    data?.metadata.volatility_date &&
    alternate.data.metadata.window_sessions === alternateWindow &&
    alternate.data.metadata.snapshot_id === data.metadata.snapshot_id &&
    alternate.data.metadata.volatility_date === data.metadata.volatility_date
      ? alternate.data.summary.current
      : null
  const zScore =
    data && data.summary.percentile !== null
      ? historicalZScore(data.summary.current, data.reference_distribution)
      : null
  const regime = data?.summary.regime
  const regimeLabel = t(regimeText(regime))
  const riskTone =
    regime === 'exceptional' ? 'danger' : regime === 'elevated' ? 'caution' : 'neutral'

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/dashboard" onClick={(event) => navigate(event, '/dashboard')}>
            <ChartNoAxesCombined size={20} aria-hidden="true" />
            <span>
              Volatility<span className="brand-accent">IQ</span>
            </span>
          </a>
          <span className="header-role">{t('Analyse du risque actions')}</span>
          <form
            className="ticker-search"
            onSubmit={(event) => {
              event.preventDefault()
              const term = search.trim().toLowerCase()
              if (!term) return
              const match = instruments.find(
                ({ symbol, name }) =>
                  symbol.toLowerCase().includes(term) || name.toLowerCase().includes(term),
              )
              if (match) {
                setSymbol(match.symbol)
                setSearch('')
              }
            }}
          >
            <Search size={16} aria-hidden="true" />
            <input
              aria-label={t('Rechercher un instrument')}
              list="tickers"
              value={search}
              placeholder={t('Rechercher un instrument')}
              onChange={(event) => setSearch(event.target.value)}
            />
            <datalist id="tickers">
              {instruments.map(({ symbol, name }) => (
                <option key={symbol} value={symbol}>
                  {name}
                </option>
              ))}
            </datalist>
          </form>
          <details className="header-menu">
            <summary aria-label={t('État des données')}>
              <Bell size={17} aria-hidden="true" />
            </summary>
            <div className="panel">
              <h3>{t('État des données')}</h3>
              {status ? (
                <p>
                  {status.stale ? t('Données à actualiser') : t('Instantané disponible')} ·{' '}
                  {dateLabel(status.as_of)}
                </p>
              ) : (
                <p>{t('Instantané indisponible.')}</p>
              )}
              {synthetic && <p>{t('Données synthétiques.')}</p>}
            </div>
          </details>
          <details className="header-menu">
            <summary aria-label={t('Réglages')}>
              <Settings size={17} aria-hidden="true" />
            </summary>
            <div className="panel">
              <button
                className="retry-button"
                type="button"
                onClick={() => {
                  setSymbol('ENR.DE')
                  setHorizon(60)
                  setAsOf('')
                  setCustomStart('')
                  setBenchmark('all')
                  setWindow(20)
                  setReferenceYears(5)
                }}
              >
                {t('Réinitialiser les filtres')}
              </button>
            </div>
          </details>
        </div>
      </header>
      <nav className="workspace-nav" aria-label={t('Navigation du tableau de bord')}>
        {pages.map(({ path: route, label, icon: Icon }) => (
          <a
            key={route}
            href={route}
            aria-current={path === route ? 'page' : undefined}
            onClick={(event) => navigate(event, route)}
          >
            <Icon size={16} aria-hidden="true" /> {label}
          </a>
        ))}
      </nav>

      <main id="top" className="main-container">
        <h1 className={dashboard ? 'sr-only' : 'page-title'}>{pageTitle}</h1>
        {needsAnalytics && (
          <section
            className={comparisons ? 'controls comparison-controls' : 'controls'}
            aria-label={t("Paramètres d'analyse")}
          >
            {!comparisons && (
              <div className="control-group instrument-control">
                <label htmlFor="instrument">Instrument</label>
                <div className="select-wrap">
                  <select
                    id="instrument"
                    value={symbol}
                    onChange={(event) => setSymbol(event.target.value)}
                  >
                    {(
                      instrumentsQuery.data ?? [
                        { symbol: 'ENR.DE', name: 'Siemens Energy' },
                        { symbol: 'S92.DE', name: 'SMA Solar Technology' },
                      ]
                    ).map((instrument) => (
                      <option key={instrument.symbol} value={instrument.symbol}>
                        {instrument.name} · {instrument.symbol}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className="control-group">
              <label htmlFor="horizon">{t('Période affichée')}</label>
              <div className="select-wrap">
                <select
                  id="horizon"
                  value={horizon}
                  onChange={(event) => setHorizon(Number(event.target.value))}
                >
                  <option value={1}>{t('1 mois')}</option>
                  <option value={3}>{t('3 mois')}</option>
                  <option value={6}>{t('6 mois')}</option>
                  <option value={12}>{t('1 an')}</option>
                  <option value={36}>{t('3 ans')}</option>
                  <option value={60}>{t('5 ans')}</option>
                  <option value={0}>{t('Personnalisée')}</option>
                </select>
              </div>
            </div>
            <div className="control-group">
              <label htmlFor="window">{t('Fenêtre de calcul')}</label>
              <div className="select-wrap">
                <select
                  id="window"
                  value={window}
                  onChange={(event) => setWindow(Number(event.target.value) as VolatilityWindow)}
                >
                  {WINDOWS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                      {' ' + t('séances')}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="control-group">
              <label htmlFor="reference">{t('Référence historique')}</label>
              <div className="select-wrap">
                <select
                  id="reference"
                  value={referenceYears}
                  onChange={(event) => setReferenceYears(Number(event.target.value))}
                >
                  <option value={3}>{t('3 ans')}</option>
                  <option value={5}>{t('5 ans')}</option>
                  <option value={1}>{t('1 an')}</option>
                </select>
              </div>
            </div>
            <div className="control-group">
              <label htmlFor="as-of">{t('Date d’analyse')}</label>
              <input
                id="as-of"
                type="date"
                value={asOf}
                max={statusQuery.data?.as_of}
                onChange={(event) => setAsOf(event.target.value)}
              />
            </div>
            {horizon === 0 && (
              <div className="control-group">
                <label htmlFor="custom-start">{t('Date de début')}</label>
                <input
                  id="custom-start"
                  type="date"
                  value={customStart}
                  max={end}
                  onChange={(event) => setCustomStart(event.target.value)}
                />
              </div>
            )}
            {!comparisons && (
              <div className="control-group">
                <label htmlFor="benchmark">{t('Indice de référence')}</label>
                <select
                  id="benchmark"
                  value={benchmark}
                  onChange={(event) => setBenchmark(event.target.value)}
                >
                  <option value="all">{t('DAX et STOXX Europe 600')}</option>
                  <option value="^GDAXI">DAX</option>
                  <option value="^STOXX">STOXX Europe 600</option>
                </select>
              </div>
            )}
          </section>
        )}
        {invalidDates && needsAnalytics && (
          <p role="alert" className="warning-banner">
            {t('Sélectionnez une période valide dans les données disponibles.')}
          </p>
        )}
        {path === '/methodology' && <MethodologyPage />}
        {path === '/data-operations' && <DataOperationsPage />}
        {path === '/settings' && (
          <SettingsPage
            preferences={preferences}
            update={(value) => setPreferences((old) => ({ ...old, ...value }))}
          />
        )}
        {path === '/reports' && (
          <ReportBuilder
            key={reportKind}
            initialKind={reportKind}
            start={start}
            end={end}
            symbol={symbol}
            window={window}
            referenceYears={referenceYears}
            available={available}
            initialBenchmark={initialBenchmark}
            defaultLanguage={preferences.reportLanguage}
            boundaries={preferences.boundaries}
            annualizationFactor={preferences.annualizationFactor}
          />
        )}
        {loading && (
          <div role="status" className="state-card">
            <RefreshCcw size={22} />
            <h2>{t('Chargement des données…')}</h2>
          </div>
        )}
        {failed && needsAnalytics && path !== '/reports' && (
          <div role="alert" className="state-card">
            <Database size={25} />
            <h2>{t('Données indisponibles')}</h2>
            <p>
              {t(
                'Le snapshot de marché est indisponible. Vérifiez le service de données puis réessayez.',
              )}
            </p>
            <button
              type="button"
              className="retry-button"
              onClick={() => queryClient.invalidateQueries()}
            >
              {t('Réessayer')}
            </button>
          </div>
        )}

        {synthetic &&
          !invalidDates &&
          !loading &&
          !failed &&
          (comparisons || (canAnalyze && data)) && (
            <div className="warning-banner synthetic-banner" role="status">
              <Info size={17} />
              <span>{t('Données synthétiques')}</span>
            </div>
          )}
        {comparisons && status && start && !invalidDates && !loading && !failed && (
          <>
            {status.stale && (
              <div className="warning-banner" role="status">
                <Info size={17} />
                <span>{t('Données à actualiser.')}</span>
              </div>
            )}
            <MultiAssetComparison
              start={start}
              end={end}
              snapshotId={status.snapshot_id}
              window={window}
              referenceYears={referenceYears}
              available={available}
              initialBenchmark={initialBenchmark}
              annualizationFactor={preferences.annualizationFactor}
            />
          </>
        )}
        {canAnalyze && !loading && !failed && data && (
          <>
            {(status?.stale || data.metadata.warnings.length > 0) && (
              <div className="warning-banner" role="status">
                <Info size={17} />
                <span>
                  {data.metadata.warnings
                    .map((warning) => {
                      const missing = /^(\d+) séances absentes$/.exec(warning)
                      return missing
                        ? t('{count} séances absentes', { count: numeric(Number(missing[1])) })
                        : t(warning)
                    })
                    .join(' · ') || t('Données à actualiser.')}
                </span>
              </div>
            )}
            <div className="section-heading">
              <div>
                <h2>
                  {activeName} <span className="symbol-label">{symbol}</span>
                </h2>
              </div>
              {data.price_series.length > 0 && (
                <span className="analysis-range">
                  {dateLabel(data.price_series[0].date)} –{' '}
                  {dateLabel(data.price_series.at(-1)?.date ?? null)}
                </span>
              )}
            </div>
            {(dashboard || riskAnalysis) && (
              <>
                <section className="kpi-grid" aria-label={t('Indicateurs de volatilité')}>
                  <article className="kpi-card primary-kpi">
                    <span className="kpi-label">{t('Volatilité actuelle')}</span>
                    <strong>{formatPercent(data.summary.current)}</strong>
                    <span className="kpi-foot">
                      {t('Annualisée ·') + ' '}
                      {window}
                      {' ' + t('séances')}
                    </span>
                  </article>
                  {dashboard && (
                    <article className="kpi-card">
                      <span className="kpi-label">
                        {t('Volatilité') + ' '}
                        {alternateWindow}
                        {' ' + t('séances')}
                      </span>
                      <strong>{formatPercent(alternative)}</strong>
                      <span className="kpi-foot">{t('Annualisée')}</span>
                    </article>
                  )}
                  <article className="kpi-card">
                    <span
                      className="kpi-label"
                      title={t('Valeur centrale des observations de référence')}
                    >
                      {t('Médiane historique')}
                    </span>
                    <strong>{formatPercent(data.summary.median)}</strong>
                    {data.summary.mean != null && (
                      <span className="kpi-foot">
                        {t('Moy.') + ' '}
                        {formatPercent(data.summary.mean)}
                      </span>
                    )}
                  </article>
                  <article className="kpi-card">
                    <span className="kpi-label">{t('Rang historique')}</span>
                    <strong>{formatPercentile(data.summary.percentile)}</strong>
                    <span className="kpi-foot">{data.metadata.reference_count} observations</span>
                  </article>
                  <article className="kpi-card">
                    <span className="kpi-label">{t('Score Z')}</span>
                    <strong>
                      {numeric(zScore, {
                        signDisplay: 'exceptZero',
                        maximumFractionDigits: 2,
                        minimumFractionDigits: 2,
                      })}
                    </strong>
                    <span className="kpi-foot">{t('Écarts-types')}</span>
                  </article>
                  <article className="kpi-card">
                    <span className="kpi-label">{t('Repli maximal')}</span>
                    <strong className="loss-value">{formatPercent(drawdown.maximum)}</strong>
                    <span className="kpi-foot">{t('Période affichée')}</span>
                  </article>
                  <article className="kpi-card">
                    <span className="kpi-label">{t('Régime de volatilité')}</span>
                    <strong className={`regime-value ${riskTone}`}>{regimeLabel}</strong>
                    <span className="kpi-foot">
                      {formatPercentagePoints(data.summary.difference_percentage_points)}
                      {' ' + t('vs médiane')}
                    </span>
                  </article>
                </section>

                <section
                  id="volatilite"
                  className="chart-grid"
                  aria-label={t('Évolution et contexte historique')}
                >
                  <article className="panel wide-panel">
                    <div className="panel-head">
                      <div>
                        <h3>{t('Volatilité réalisée et plage historique')}</h3>
                      </div>
                    </div>
                    <VolatilityChart
                      series={data.volatility_series}
                      highlightLatest
                      median={data.summary.median}
                      mean={data.summary.mean ?? null}
                      quantiles={data.summary.quantiles}
                      extremes={
                        data.reference_distribution.length
                          ? [
                              Math.min(...data.reference_distribution),
                              Math.max(...data.reference_distribution),
                            ]
                          : undefined
                      }
                    />
                  </article>
                  <article className="panel">
                    <div className="panel-head">
                      <div>
                        <h3>{t('Distribution historique')}</h3>
                        <p>
                          {dateLabel(data.metadata.reference_start)} –{' '}
                          {dateLabel(data.metadata.reference_end)}
                        </p>
                      </div>
                    </div>
                    <div className="chart-key">
                      <span>
                        <i className="key-line current" />
                        {' ' + t('Niveau actuel')}
                      </span>
                    </div>
                    <DistributionChart
                      values={data.reference_distribution}
                      current={data.summary.current}
                    />
                  </article>
                </section>

                {dashboard && (
                  <section className="chart-grid lower-workspace">
                    <article id="cours" className="panel price-panel">
                      <h3>{t('Cours ajusté et repli')}</h3>
                      <div className="chart-key">
                        <span>
                          <i className="key-line price" />
                          {' ' + t('Cours (')}
                          {data.metadata.currency})
                        </span>
                        <span>
                          <i className="key-line drawdown" />
                          {' ' + t('Repli (%)')}
                        </span>
                      </div>
                      <PriceChart
                        series={data.price_series}
                        currency={data.metadata.currency}
                        drawdown={drawdown.series}
                      />
                    </article>
                    <div className="side-panels">
                      <article className="panel signal-panel">
                        <h3>{t('Signal de risque')}</h3>
                        <p className={`signal-label ${riskTone}`}>{regimeLabel}</p>
                        <p className="analysis-note">
                          {regime === 'typical'
                            ? t('Dans la zone habituelle de son historique.')
                            : regime
                              ? t('Hors de la zone habituelle de son historique.')
                              : t(
                                  data.summary.current == null
                                    ? 'Volatilité indisponible : historique valide insuffisant.'
                                    : 'Comparaison historique indisponible : échantillon de référence insuffisant.',
                                )}
                        </p>
                      </article>
                      <div className="overview-details">
                        <article className="panel">
                          <h3>{t('Indices de référence')}</h3>
                          <BenchmarksTable data={data} benchmark={benchmark} />
                        </article>
                        <article className="panel" id="fiche">
                          <h3>Instrument</h3>
                          <dl className="instrument-facts">
                            <div>
                              <dt>Code</dt>
                              <dd>{symbol}</dd>
                            </div>
                            <div>
                              <dt>{t('Devise')}</dt>
                              <dd>{data.metadata.currency}</dd>
                            </div>
                            <div>
                              <dt>{t('Calendrier')}</dt>
                              <dd>Xetra</dd>
                            </div>
                            <div>
                              <dt>Source</dt>
                              <dd>{synthetic ? 'Simulation' : 'Yahoo Finance'}</dd>
                            </div>
                            <div>
                              <dt>{t('Dernière séance')}</dt>
                              <dd>
                                {dateLabel(
                                  data.metadata.last_price_date ?? data.price_series.at(-1)?.date,
                                )}
                              </dd>
                            </div>
                            {data.metadata.volatility_date &&
                              data.metadata.volatility_date !== data.metadata.last_price_date && (
                                <div>
                                  <dt>{t('Séance de volatilité')}</dt>
                                  <dd>{dateLabel(data.metadata.volatility_date)}</dd>
                                </div>
                              )}
                            <div>
                              <dt>{t('Clôture ajustée')}</dt>
                              <dd>
                                {numeric(data.price_series.at(-1)?.value, {
                                  style: 'currency',
                                  currency: data.metadata.currency,
                                })}
                              </dd>
                            </div>
                            <div>
                              <dt>{t('Variation sur la séance')}</dt>
                              <dd>
                                {formatPercent(
                                  dailyReturn == null ? null : Math.expm1(dailyReturn),
                                )}
                              </dd>
                            </div>
                          </dl>
                        </article>
                      </div>
                    </div>
                  </section>
                )}
              </>
            )}
            {path === '/regimes' && (
              <>
                <RegimeHistory
                  symbol={symbol}
                  start={start}
                  end={end}
                  window={window}
                  referenceYears={referenceYears}
                  snapshotId={data.metadata.snapshot_id}
                  alertLimits={preferences.alertLimits}
                  boundaries={preferences.boundaries}
                  annualizationFactor={preferences.annualizationFactor}
                />
                <RegimeMonitor
                  boundaries={preferences.boundaries}
                  windows={monitorWindows.map((sessions, i) => ({
                    sessions,
                    analysis:
                      monitor[i].data?.metadata.snapshot_id === data.metadata.snapshot_id
                        ? monitor[i].data
                        : undefined,
                    pending: monitor[i].isPending,
                  }))}
                />
              </>
            )}
            {path === '/portfolio' && (
              <MultiAssetPortfolio
                annualizationFactor={preferences.annualizationFactor}
                start={start}
                end={end}
                snapshotId={data.metadata.snapshot_id}
                available={available}
              />
            )}
            {riskAnalysis && (
              <RiskAnalysisPanel
                data={data}
                reportLink={
                  <a
                    className="retry-button"
                    href="/reports?kind=risk"
                    onClick={(event) => navigate(event, '/reports', '?kind=risk')}
                  >
                    {t('Préparer un rapport de risque')}
                  </a>
                }
              />
            )}
          </>
        )}
      </main>
    </div>
  )
}
