import { expect, test } from '@playwright/test'

const status = {
  snapshot_id: 'test',
  as_of: '2026-12-08',
  retrieved_at: '2026-12-09T09:00:00Z',
  provider: 'fixture',
  row_count: 600,
  missing_sessions: {},
  stale: false,
}
const instruments = [
  { symbol: 'ENR.DE', name: 'Siemens Energy', currency: 'EUR' },
  { symbol: 'S92.DE', name: 'SMA Solar Technology', currency: 'EUR' },
]
const analysis = {
  symbol: 'ENR.DE',
  metadata: {
    snapshot_id: 'test',
    as_of: '2026-12-08',
    provider: 'fixture',
    currency: 'EUR',
    adjustment_method: 'adjusted close',
    window_sessions: 20,
    annualization_factor: 252,
    volatility_unit: 'decimal_fraction',
    reference_start: '2023-12-08',
    reference_end: '2026-12-07',
    reference_count: 300,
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
    quantiles: { q25: 0.2, q50: 0.248, q75: 0.3 },
    interpretation_fr: 'Volatilité élevée par rapport à son historique.',
  },
  price_series: [
    { date: '2026-12-07', value: 100 },
    { date: '2026-12-08', value: 102 },
  ],
  volatility_series: [
    { date: '2026-12-07', value: 0.3 },
    { date: '2026-12-08', value: 0.324 },
  ],
  reference_distribution: [0.2, 0.25, 0.3],
}

test('renders all charts and updates the selected instrument without browser errors', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ json: status }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/analytics/*', (route) => route.fulfill({ json: analysis }))

  await page.goto('/')
  await expect(page.getByText('32,4 %')).toBeVisible()
  await expect(page.locator('.js-plotly-plot')).toHaveCount(3)
  await page.getByLabel('Instrument').selectOption('S92.DE')
  await expect(page.locator('.section-heading h2')).toContainText('SMA Solar Technology')
  await page.getByLabel('Fenêtre de calcul').selectOption('60')
  await expect(page.getByText('Annualisée · 60 séances de bourse')).toBeVisible()
  expect(errors).toEqual([])
})

test('fits the mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ json: status }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/analytics/*', (route) => route.fulfill({ json: analysis }))

  await page.goto('/')
  await expect(page.locator('.js-plotly-plot')).toHaveCount(3)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
