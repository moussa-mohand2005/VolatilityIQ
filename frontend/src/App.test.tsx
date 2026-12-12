import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App'

vi.mock('./Charts', () => ({
  VolatilityChart: () => <div>Graphique volatilité</div>,
  DistributionChart: () => <div>Distribution historique</div>,
  PriceChart: () => <div>Graphique cours</div>,
}))

const analysis = {
  symbol: 'ENR.DE',
  metadata: {
    snapshot_id: 'abc',
    as_of: '2026-12-08',
    provider: 'yfinance',
    currency: 'EUR',
    adjustment_method: 'Yahoo adjusted close',
    window_sessions: 20,
    annualization_factor: 252,
    volatility_unit: 'decimal_fraction',
    reference_start: '2023-12-08',
    reference_end: '2026-12-07',
    reference_count: 700,
    metric_version: 'realized-v1',
    warnings: [],
  },
  summary: {
    current: 0.324,
    median: 0.248,
    percentile: 87,
    difference_percentage_points: 7.6,
    regime: 'elevated',
    reason: null,
    quantiles: { q10: 0.1, q25: 0.2, q50: 0.248, q75: 0.3, q90: 0.4 },
    interpretation_fr: 'Volatilité élevée par rapport à son historique.',
  },
  price_series: [{ date: '2026-12-08', value: 100 }],
  volatility_series: [{ date: '2026-12-08', value: 0.324 }],
  reference_distribution: [0.2, 0.3],
}

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('dashboard', () => {
  it('shows loading and then the contextual risk metrics', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => ({
        ok: true,
        json: async () =>
          input.includes('/data/status')
            ? {
                as_of: '2026-12-08',
                stale: false,
                provider: 'yfinance',
                retrieved_at: '2026-12-09T09:00:00Z',
                snapshot_id: 'abc',
                row_count: 2604,
                missing_sessions: {},
              }
            : input.includes('/instruments')
              ? [
                  { symbol: 'ENR.DE', name: 'Siemens Energy', currency: 'EUR' },
                  { symbol: 'S92.DE', name: 'SMA Solar Technology', currency: 'EUR' },
                ]
              : analysis,
      })),
    )

    renderApp()

    expect(screen.getByText(/Chargement des données/i)).toBeInTheDocument()
    expect(await screen.findByText('32,4 %')).toBeInTheDocument()
    expect(screen.getByText('24,8 %')).toBeInTheDocument()
    expect(screen.getByText('87e')).toBeInTheDocument()
    expect(screen.getByText('Hors de la zone habituelle de son historique.')).toBeInTheDocument()
  })

  it('shows a clear retry state when the source is unavailable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    )

    renderApp()

    expect(await screen.findByText(/Données indisponibles/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Réessayer/i })).toBeInTheDocument()
  })

  it('requests a new coherent analysis when the instrument changes', async () => {
    const paths: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        paths.push(input)
        return {
          ok: true,
          json: async () =>
            input.includes('/data/status')
              ? {
                  as_of: '2026-12-08',
                  stale: false,
                  provider: 'yfinance',
                  retrieved_at: '2026-12-09T09:00:00Z',
                  snapshot_id: 'abc',
                  row_count: 2604,
                  missing_sessions: {},
                }
              : input.includes('/instruments')
                ? [
                    { symbol: 'ENR.DE', name: 'Siemens Energy', currency: 'EUR' },
                    { symbol: 'S92.DE', name: 'SMA Solar Technology', currency: 'EUR' },
                  ]
                : analysis,
        }
      }),
    )

    renderApp()
    await screen.findByText('32,4 %')
    fireEvent.change(screen.getByLabelText('Instrument'), { target: { value: 'S92.DE' } })

    await waitFor(() => expect(paths.some((path) => path.includes('/analytics/S92.DE'))).toBe(true))
  })

  it('labels offline synthetic observations throughout the view', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => ({
        ok: true,
        json: async () =>
          input.includes('/data/status')
            ? {
                as_of: '2026-12-08',
                stale: false,
                provider: 'synthetic_fixture',
                retrieved_at: '2026-12-09T09:00:00Z',
                snapshot_id: 'abc',
                row_count: 2604,
                missing_sessions: {},
              }
            : input.includes('/instruments')
              ? [{ symbol: 'ENR.DE', name: 'Siemens Energy', currency: 'EUR' }]
              : input.endsWith('/reports')
                ? []
                : { ...analysis, metadata: { ...analysis.metadata, provider: 'synthetic_fixture' } },
      })),
    )

    renderApp()

    expect(await screen.findByText(/Données synthétiques/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('link', { name: 'Reports' }))
    fireEvent.click(screen.getByLabelText('État des données'))
    expect(screen.getByText('Données synthétiques.')).toBeVisible()
    expect(await screen.findByText('Aucun rapport enregistré.')).toBeVisible()
  })
})
