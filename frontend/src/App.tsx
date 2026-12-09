import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  Database,
  Info,
  RefreshCcw,
  ShieldCheck,
} from 'lucide-react'
import { useState } from 'react'
import { fetchAnalytics, fetchInstruments, fetchStatus } from './api'
import { DistributionChart, PriceChart, VolatilityChart } from './Charts'
import { formatPercent, formatPercentagePoints, formatPercentile } from './format'

type Window = 20 | 60 | 120

function yearsBefore(value: string, years: number): string {
  const date = new Date(`${value}T12:00:00Z`)
  date.setUTCFullYear(date.getUTCFullYear() - years)
  return date.toISOString().slice(0, 10)
}

function dateLabel(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${value}T12:00:00Z`))
    : '—'
}

const regimeLabel: Record<string, string> = {
  very_low: 'Très faible',
  low: 'Faible',
  typical: 'Habituel',
  elevated: 'Élevé',
  exceptional: 'Exceptionnel',
}

export default function App() {
  const queryClient = useQueryClient()
  const [symbol, setSymbol] = useState('ENR.DE')
  const [horizon, setHorizon] = useState(1)
  const [window, setWindow] = useState<Window>(20)
  const [referenceYears, setReferenceYears] = useState(3)
  const statusQuery = useQuery({ queryKey: ['status'], queryFn: fetchStatus })
  const instrumentsQuery = useQuery({ queryKey: ['instruments'], queryFn: fetchInstruments })
  const start = statusQuery.data ? yearsBefore(statusQuery.data.as_of, horizon) : ''
  const analyticsQuery = useQuery({
    queryKey: ['analytics', symbol, start, window, referenceYears],
    queryFn: () => fetchAnalytics(symbol, start, window, referenceYears),
    enabled: Boolean(start),
  })
  const failed = statusQuery.isError || instrumentsQuery.isError || analyticsQuery.isError
  const loading =
    !failed && (statusQuery.isPending || instrumentsQuery.isPending || analyticsQuery.isPending)
  const data = analyticsQuery.data
  const status = statusQuery.data
  const activeName =
    instrumentsQuery.data?.find((instrument) => instrument.symbol === symbol)?.name ?? symbol

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="#top" aria-label="VolatilityIQ, accueil">
            <span className="brand-mark">
              <Activity size={19} strokeWidth={2.3} />
            </span>
            <span>
              VOLATILITY<span className="brand-accent">IQ</span>
            </span>
          </a>
          <div className="header-right">
            <span className="header-tag">ANALYSE DE RISQUE · ACTIONS EUROPÉENNES</span>
            <span className="header-divider" />
            <span className="header-status">
              <span className={`status-dot ${status?.stale ? 'warning' : ''}`} />
              {status?.stale ? 'Données à actualiser' : 'Données de clôture'}
            </span>
          </div>
        </div>
      </header>

      <main id="top" className="main-container">
        <div className="breadcrumb">
          TABLEAU DE BORD <span>/</span> ANALYSE DE VOLATILITÉ
        </div>
        <section className="intro">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" /> INTELLIGENCE DU RISQUE
            </div>
            <h1>
              La volatilité, <em>en perspective.</em>
            </h1>
            <p>
              Comprenez l'évolution du risque d'un titre et situez son niveau actuel par rapport à
              son propre historique.
            </p>
          </div>
          <div className="intro-meta">
            <CalendarDays size={16} />
            <span>
              Dernière séance <strong>{dateLabel(status?.as_of ?? null)}</strong>
            </span>
          </div>
        </section>

        <section className="controls" aria-label="Paramètres d'analyse">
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
          <div className="control-group">
            <label htmlFor="horizon">Période affichée</label>
            <div className="select-wrap">
              <select
                id="horizon"
                value={horizon}
                onChange={(event) => setHorizon(Number(event.target.value))}
              >
                <option value={1}>1 an</option>
                <option value={3}>3 ans</option>
                <option value={5}>5 ans</option>
              </select>
            </div>
          </div>
          <div className="control-group">
            <label htmlFor="window">Fenêtre de calcul</label>
            <div className="select-wrap">
              <select
                id="window"
                value={window}
                onChange={(event) => setWindow(Number(event.target.value) as Window)}
              >
                <option value={20}>20 séances</option>
                <option value={60}>60 séances</option>
                <option value={120}>120 séances</option>
              </select>
            </div>
          </div>
          <div className="control-group">
            <label htmlFor="reference">Référence historique</label>
            <div className="select-wrap">
              <select
                id="reference"
                value={referenceYears}
                onChange={(event) => setReferenceYears(Number(event.target.value))}
              >
                <option value={3}>3 ans</option>
                <option value={5}>5 ans</option>
                <option value={1}>1 an</option>
              </select>
            </div>
          </div>
        </section>

        {loading && (
          <div role="status" className="state-card">
            <RefreshCcw className="spin" size={22} />
            <h2>Chargement des données…</h2>
            <p>Préparation de l'analyse de volatilité.</p>
          </div>
        )}
        {failed && (
          <div role="alert" className="state-card">
            <Database size={25} />
            <h2>Données indisponibles</h2>
            <p>
              Le snapshot de marché est indisponible. Vérifiez le service de données puis réessayez.
            </p>
            <button
              type="button"
              className="retry-button"
              onClick={() => queryClient.invalidateQueries()}
            >
              Réessayer
            </button>
          </div>
        )}

        {!loading && !failed && data && (
          <>
            {(status?.stale || data.metadata.warnings.length > 0) && (
              <div className="warning-banner" role="status">
                <Info size={17} />
                <span>
                  {status?.stale ? 'Les données ne couvrent pas la dernière séance terminée. ' : ''}
                  {data.metadata.warnings.join(' · ')}
                </span>
              </div>
            )}
            <div className="section-heading">
              <div>
                <span className="section-kicker">SYNTHÈSE</span>
                <h2>
                  {activeName} <span className="symbol-label">{symbol}</span>
                </h2>
              </div>
              <span className="as-of-label">AU {dateLabel(data.metadata.as_of).toUpperCase()}</span>
            </div>
            <section className="kpi-grid" aria-label="Indicateurs de volatilité">
              <article className="kpi-card featured">
                <span className="kpi-label">
                  VOLATILITÉ ACTUELLE <Info size={14} aria-hidden="true" />
                </span>
                <strong>{formatPercent(data.summary.current)}</strong>
                <span className="kpi-foot">Annualisée · {window} séances de bourse</span>
              </article>
              <article className="kpi-card">
                <span className="kpi-label">MÉDIANE HISTORIQUE</span>
                <strong>{formatPercent(data.summary.median)}</strong>
                <span className="kpi-foot">Référence de {referenceYears} ans</span>
              </article>
              <article className="kpi-card">
                <span className="kpi-label">RANG HISTORIQUE</span>
                <strong>{formatPercentile(data.summary.percentile)}</strong>
                <span className="kpi-foot">Sur {data.metadata.reference_count} observations</span>
              </article>
              <article className="kpi-card">
                <span className="kpi-label">SITUATION ACTUELLE</span>
                <strong className="regime-value">
                  {data.summary.regime ? regimeLabel[data.summary.regime] : 'Indisponible'}
                </strong>
                <span className="kpi-foot">
                  {formatPercentagePoints(data.summary.difference_percentage_points)} vs médiane
                </span>
              </article>
            </section>

            <section className="chart-grid" aria-label="Évolution et contexte historique">
              <article className="panel wide-panel">
                <div className="panel-head">
                  <div>
                    <span className="section-kicker">ÉVOLUTION</span>
                    <h3>Volatilité réalisée</h3>
                    <p>Fenêtre glissante de {window} séances, annualisée</p>
                  </div>
                  <span className="panel-icon">
                    <Activity size={17} />
                  </span>
                </div>
                <div className="chart-key">
                  <span>
                    <i className="key-line main" /> Volatilité
                  </span>
                  <span>
                    <i className="key-line dashed" /> Médiane de référence
                  </span>
                  <span>
                    <i className="key-box" /> Q25–Q75 de référence
                  </span>
                </div>
                <VolatilityChart
                  series={data.volatility_series}
                  median={data.summary.median}
                  quantiles={data.summary.quantiles}
                />
              </article>
              <article className="panel">
                <div className="panel-head">
                  <div>
                    <span className="section-kicker">CONTEXTE</span>
                    <h3>Distribution historique</h3>
                    <p>
                      Référence : {dateLabel(data.metadata.reference_start)} –{' '}
                      {dateLabel(data.metadata.reference_end)}
                    </p>
                  </div>
                  <span className="panel-icon">
                    <ArrowUpRight size={17} />
                  </span>
                </div>
                <div className="chart-key">
                  <span>
                    <i className="key-line current" /> Niveau actuel
                  </span>
                </div>
                <DistributionChart
                  values={data.reference_distribution}
                  current={data.summary.current}
                />
              </article>
            </section>

            <section className="lower-grid">
              <article className="panel price-panel">
                <div className="panel-head">
                  <div>
                    <span className="section-kicker">COURS</span>
                    <h3>Prix de clôture ajusté</h3>
                    <p>Évolution du titre · {data.metadata.currency}</p>
                  </div>
                </div>
                <PriceChart series={data.price_series} currency={data.metadata.currency} />
              </article>
              <article className="insight-panel">
                <div className="insight-icon">
                  <ShieldCheck size={20} />
                </div>
                <span className="section-kicker">LECTURE DU RISQUE</span>
                <h3>Ce que disent les données</h3>
                <p className="insight-copy">{data.summary.interpretation_fr}</p>
                <div className="insight-note">
                  <Info size={16} />
                  <span>
                    Cette analyse décrit la variabilité passée des rendements. Elle ne constitue ni
                    une prévision ni un conseil d'investissement.
                  </span>
                </div>
              </article>
            </section>

            <section className="method-section" aria-label="Méthodologie et provenance">
              <div>
                <span className="section-kicker">TRANSPARENCE</span>
                <h2>Méthodologie & données</h2>
              </div>
              <div className="method-grid">
                <div>
                  <h4>Calcul de volatilité</h4>
                  <p>
                    Écart-type des rendements logarithmiques quotidiens du cours ajusté sur {window}{' '}
                    séances valides, multiplié par √252. Les fenêtres incomplètes restent
                    indisponibles.
                  </p>
                </div>
                <div>
                  <h4>Comparaison historique</h4>
                  <p>
                    Le percentile compare la valeur actuelle aux observations antérieures des{' '}
                    {referenceYears} dernières années, sans inclure la séance actuelle. Les égalités
                    utilisent le rang moyen.
                  </p>
                </div>
                <div>
                  <h4>Source & fraîcheur</h4>
                  <p>
                    Données journalières Yahoo Finance via yfinance, en EUR. Dernière observation :{' '}
                    {dateLabel(data.metadata.as_of)}. Snapshot{' '}
                    {data.metadata.snapshot_id.slice(0, 8)}.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </main>
      <footer className="site-footer">
        <span>
          VOLATILITYIQ <span>·</span> ANALYSE DES MARCHÉS EUROPÉENS
        </span>
        <span>Prototype d'analyse descriptive · Données à vérifier avant toute décision</span>
      </footer>
    </div>
  )
}
