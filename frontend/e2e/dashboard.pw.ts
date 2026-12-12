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
    volatility_date: '2026-12-08',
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
    quantiles: { q10: 0.15, q25: 0.2, q50: 0.248, q75: 0.3, q90: 0.38 },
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
  return_series: [
    { date: '2026-12-07', value: 0.01 },
    { date: '2026-12-08', value: -0.02 },
  ],
}

test('renders all charts and updates the selected instrument without browser errors', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ json: status }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/analytics/*', (route) => {
    const window = Number(new URL(route.request().url()).searchParams.get('window'))
    return route.fulfill({
      json: {
        ...analysis,
        metadata: { ...analysis.metadata, window_sessions: window },
        summary: { ...analysis.summary, current: window === 60 ? 0.281 : 0.324 },
      },
    })
  })

  await page.goto('/')
  await expect(page.locator('.primary-kpi strong')).toHaveText('32,4 %')
  await expect(page.locator('.js-plotly-plot')).toHaveCount(3)
  await expect(page.locator('.annotation-text')).toHaveText('32,4 %')
  await expect(page.locator('.js-plotly-plot').nth(1).locator('.xtick').first()).toBeVisible()
  await expect(
    page
      .locator('.js-plotly-plot')
      .nth(1)
      .locator('.xtick')
      .filter({ hasText: /1970|00:00/ }),
  ).toHaveCount(0)
  await page.getByLabel('Instrument', { exact: true }).selectOption('S92.DE')
  await expect(page.locator('.section-heading h2')).toContainText('SMA Solar Technology')
  await page.getByLabel('Fenêtre de calcul').selectOption('60')
  await expect(page.locator('.primary-kpi strong')).toHaveText('28,1 %')
  expect(errors).toEqual([])
})

test('keeps the desktop sidebar in place when the page scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 540 })
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ json: status }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/analytics/*', (route) => route.fulfill({ json: analysis }))

  await page.goto('/')
  await expect(page.locator('.js-plotly-plot')).toHaveCount(3)
  const sidebar = page.getByRole('navigation')
  const top = await sidebar.evaluate((element) => element.getBoundingClientRect().top)
  await page.evaluate(() => window.scrollTo(0, 300))
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  await expect
    .poll(() => sidebar.evaluate((element) => element.getBoundingClientRect().top))
    .toBe(top)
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

test('navigates between separate desk pages and exports a report', async ({ page }) => {
  await page.route('**/api/v1/data/status', (route) =>
    route.fulfill({
      json: { ...status, available_symbols: ['ENR.DE', 'S92.DE', '^GDAXI', '^STOXX'] },
    }),
  )
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/analytics/*', (route) => {
    const url = new URL(route.request().url())
    const symbol = url.pathname.split('/').at(-1)
    return route.fulfill({ json: { ...analysis, symbol } })
  })
  await page.route('**/api/v1/regimes/*', (route) => {
    const current = {
      date: '2026-12-08',
      volatility: 0.324,
      percentile: 91,
      regime: 'exceptional',
      z_score: 2.1,
      robust_z: 3.6,
      reference_count: 300,
      reference_start: '2023-12-08',
      reference_end: '2026-12-07',
      source_snapshot_id: 'test',
      source_retrieved_at: '2026-12-08T19:00:00Z',
    }
    return route.fulfill({
      json: {
        snapshot_id: 'test',
        provider: 'fixture',
        source_vintage_retrieved_at: '2026-12-09T09:00:00Z',
        mode: new URL(route.request().url()).searchParams.get('mode'),
        analysis_end: current.date,
        current,
        timeline: [current],
        classified_sessions: 1,
        classification_min_observations: 252,
        distribution: { exceptional: 1 },
        transitions: [],
        stress_periods: [],
        alerts: [
          {
            date: current.date,
            kind: 'high_percentile',
            regime: current.regime,
            value: 91,
            threshold: 90,
          },
        ],
      },
    })
  })
  const risk = {
    return: 0.05,
    volatility: 0.3,
    drawdown: -0.15,
    sharpe: 0.5,
    var_95: 0.025,
    es_95: 0.04,
  }
  const sample = { sessions: 30, effective_start: '2026-12-07', effective_end: '2026-12-08' }
  await page.route('**/api/v1/comparisons?*', (route) =>
    route.fulfill({
      json: {
        ...sample,
        correlation: {},
        rows: instruments.map(({ symbol, name }) => ({
          symbol,
          name,
          risk,
          window_volatility: 0.32,
          percentile: 87,
          beta: null,
          relative_volatility: null,
          performance: analysis.price_series,
          volatility_series: analysis.volatility_series,
          rolling_correlation: [],
        })),
      },
    }),
  )
  await page.route('**/api/v1/portfolio', (route) => {
    const payload = route.request().postDataJSON()
    expect(
      payload.allocations.reduce(
        (total: number, item: { weight: number }) => total + item.weight,
        0,
      ),
    ).toBe(100)
    return route.fulfill({
      json: {
        ...sample,
        risk,
        correlation: {},
        shock: 0,
        series: analysis.price_series,
        drawdown: [],
        constituents: [],
        exposures: { market: { DE: 100 }, sector: { industrials: 100 }, currency: { EUR: 100 } },
      },
    })
  })
  const reportId = '85fe97b3c91449f2a1773eece8efb003'
  await page.route('**/api/v1/reports?limit=*', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/v1/reports', (route) => {
    const parameters = route.request().postDataJSON()
    expect(parameters.kind).toBe('volatility')
    expect(parameters.language).toBe('en')
    return route.fulfill({
      status: 201,
      json: {
        id: reportId,
        parameters,
        title: 'Volatility analysis',
        summary: 'Historical percentile at 87.0.',
        methodology_version: 'report-v1',
        created_at: '2026-12-09T09:00:01Z',
        snapshot_id: 'test',
        provider: 'fixture',
        metrics: [],
        chart: null,
      },
    })
  })
  await page.route('**/api/v1/reports/*/export/csv', (route) =>
    route.fulfill({
      body: 'symbol,percentile\nENR.DE,87',
      contentType: 'text/csv',
      headers: { 'Content-Disposition': 'attachment; filename=volatilityiq-' + reportId + '.csv' },
    }),
  )
  await page.goto('/risk-analysis')
  await expect(page.getByRole('heading', { name: 'Risk Analysis' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Risk Analysis' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(page.getByRole('heading', { name: 'Cours ajusté et repli' })).toHaveCount(0)

  await page.getByRole('link', { name: 'Comparisons' }).click()
  await expect(page).toHaveURL(/\/comparisons$/)
  await expect(page.getByRole('rowheader', { name: 'S92.DE' })).toBeVisible()
  await expect(page.getByLabel('Instrument', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Indice de référence', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('checkbox')).toHaveCount(4)
  await expect(page.getByRole('heading', { name: /Siemens Energy/ })).toHaveCount(0)
  const equityRequests: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/v1/analytics/'))
      equityRequests.push(request.url())
  })
  await page.reload()
  await expect(page.getByRole('rowheader', { name: 'S92.DE' })).toBeVisible()
  expect(equityRequests).toEqual([])

  await page.getByRole('link', { name: 'Regime Monitor' }).click()
  await expect(page.getByRole('rowheader', { name: '120' })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'Percentile élevé' })).toBeVisible()
  await page.getByLabel('Seuil percentile', { exact: true }).fill('95')
  const [changed] = await Promise.all([
    page.waitForResponse(
      (response) => new URL(response.url()).searchParams.get('percentile_alert') === '95',
    ),
    page.getByRole('button', { name: 'Appliquer les seuils' }).click(),
  ])
  expect(changed.ok()).toBeTruthy()

  await page.getByRole('link', { name: 'Portfolio' }).click()
  await expect(page.getByLabel('Poids ENR.DE', { exact: true })).toHaveValue('50')
  await page.getByLabel('Poids ENR.DE', { exact: true }).fill('55')
  await expect(page.getByRole('button', { name: 'Simuler l’allocation' })).toBeDisabled()
  await page.getByLabel('Poids S92.DE', { exact: true }).fill('45')
  await page.getByRole('button', { name: 'Simuler l’allocation' }).click()
  await expect(page.locator('.js-plotly-plot')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Marché de référence' })).toContainText('Allemagne')
  await expect(page.getByRole('region', { name: 'Devise des séries' })).toContainText('100,0 %')

  await page.getByRole('link', { name: 'Reports' }).click()
  await page.getByLabel('Langue du rapport').selectOption('en')
  await page.getByRole('button', { name: 'Générer le rapport' }).click()
  await expect(page.getByRole('heading', { name: 'Volatility analysis' })).toBeVisible()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'CSV', exact: true }).click(),
  ])
  expect(download.suggestedFilename()).toBe('volatilityiq-' + reportId + '.csv')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Portfolio', exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Methodology' }).click()
  await expect(page).toHaveURL(/\/methodology$/)
  await expect(page.getByRole('heading', { name: 'Mesures financières' })).toBeVisible()

  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Thème', { exact: true }).selectOption('light')
  await page.getByLabel('Période d’analyse par défaut', { exact: true }).selectOption('12')
  await page.getByLabel('Indice de référence par défaut', { exact: true }).selectOption('^GDAXI')
  await page.getByLabel('Langue des rapports par défaut', { exact: true }).selectOption('en')
  await page.getByLabel('Séances par an', { exact: true }).selectOption('365')
  await page.getByLabel('Afficher la grille des graphiques').uncheck()
  await page.getByLabel('Faible à partir du percentile', { exact: true }).fill('30')
  const saveThresholds = page.getByRole('button', { name: 'Enregistrer les seuils' })
  await saveThresholds.click()
  await expect(page.getByRole('alert')).toHaveText(
    'Les quatre limites de régime doivent être croissantes.',
  )
  await page.getByLabel('Faible à partir du percentile', { exact: true }).fill('12')
  await page.getByLabel('Alerte percentile', { exact: true }).fill('96')
  await saveThresholds.click()
  await expect(page.getByText('Seuils enregistrés.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Thème', { exact: true })).toHaveValue('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('html')).toHaveAttribute('data-chart-grid', 'hide')
  const [savedThresholds] = await Promise.all([
    page.waitForRequest((request) => request.url().includes('/api/v1/regimes/')),
    page.getByRole('link', { name: 'Regime Monitor' }).click(),
  ])
  const savedParameters = new URL(savedThresholds.url()).searchParams
  expect(savedParameters.getAll('regime_boundary')).toEqual(['12', '25', '75', '90'])
  expect(savedParameters.get('percentile_alert')).toBe('96')
  expect(savedParameters.get('annualization_factor')).toBe('365')
  await expect(page.getByLabel('Indice de référence', { exact: true })).toHaveValue('^GDAXI')
  await page.getByRole('link', { name: 'Reports' }).click()
  await expect(page.getByLabel('Langue du rapport')).toHaveValue('en')
  await page.getByRole('link', { name: 'Settings' }).click()
  await page.getByLabel('Format des nombres').selectOption('en-GB')
  await page.getByLabel('Format des dates').selectOption('iso')
  await page.getByLabel('Langue de l’interface').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Interface language')).toHaveValue('en')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText('Current volatility')).toBeVisible()
  await expect(page.getByText('32.4 %').first()).toBeVisible()
  await expect(
    page
      .locator('dd')
      .filter({ hasText: /^2026-12-08$/ })
      .first(),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Regime Monitor' }).click()
  await expect(page.getByRole('heading', { name: 'Alert centre' })).toBeVisible()
  await page.getByRole('link', { name: 'Methodology' }).click()
  await expect(page.getByRole('heading', { name: 'Financial measures' })).toBeVisible()
})

test('shows pipeline failure details without a published snapshot', async ({ page }) => {
  const run = {
    run_id: '873c75092df9483b9083d9c457bc68d99',
    provider: 'fixture',
    trigger: 'manual',
    status: 'failed',
    started_at: '2026-12-09T09:00:00Z',
    ended_at: '2026-12-09T09:00:01Z',
    duration_ms: 1000,
    records: null,
    snapshot_id: null,
    error_code: 'REFRESH_FAILED',
  }
  const observation = {
    symbol: 'S92.DE',
    rows_checked: 4,
    rows_rejected: 1,
    expected_sessions: null,
    observed_sessions: null,
    missing_sessions: [],
    quarantined: true,
    checks: [
      {
        code: 'PANDERA_POSITIVE',
        status: 'failed',
        column: 'adjusted_close',
        affected_rows: 1,
        sample_positions: [1],
      },
    ],
  }
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/data/operations', (route) => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/v1/admin/capabilities', (route) =>
    route.fulfill({ json: { enabled: false } }),
  )
  const earlier = Array.from({ length: 30 }, (_, index) => ({
    ...run,
    run_id: `abcd${String(index).padStart(6, '0')}d90484d763375a13465abc`,
    status: 'success',
    error_code: null,
  }))
  await page.route('**/api/v1/data/runs?*', (route) => {
    const parameters = new URL(route.request().url()).searchParams
    if (parameters.has('before')) {
      expect(parameters.get('before')).toBe(earlier[28].run_id)
      return route.fulfill({ json: earlier.slice(-1) })
    }
    return route.fulfill({ json: [run, ...earlier] })
  })
  await page.route('**/api/v1/data/performance', (route) =>
    route.fulfill({
      json: {
        completed: 1,
        failed: 1,
        interrupted: 0,
        success_rate: 0,
        last_success_at: null,
        runs: [{ ...run, processed_records: 4 }],
        stages: [],
        sources: [{ provider: 'fixture', attempts: 2, failed: 0, median_ms: 50 }],
      },
    }),
  )
  await page.route('**/api/v1/data/quality', (route) =>
    route.fulfill({ json: [{ ...run, observation }] }),
  )
  await page.route('**/api/v1/data/runs/*', (route) =>
    route.fulfill({
      json: {
        ...run,
        quality: [observation],
        stages: [
          {
            stage: 'validation',
            symbol: 'S92.DE',
            status: 'failed',
            started_at: run.started_at,
            ended_at: run.ended_at,
            duration_ms: 1000,
            records: null,
            missing_sessions: null,
          },
        ],
        events: [
          {
            at: run.ended_at,
            level: 'ERROR',
            code: 'STAGE_FAILED',
            stage: 'validation',
            symbol: 'S92.DE',
            error_type: 'DataQualityError',
            attempt: null,
          },
        ],
      },
    }),
  )
  await page.goto('/data-operations')
  await expect(page.getByRole('alert')).toContainText('Diagnostic de l’instantané indisponible')
  await expect(page.getByRole('rowheader', { name: 'Contrôles Pandera' })).toBeVisible()
  await expect(page.getByRole('rowheader', { name: 'PANDERA_POSITIVE' })).toBeVisible()
  await expect(page.getByText('DataQualityError')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Performance du pipeline' })).toBeVisible()
  await expect(page.getByRole('rowheader', { name: 'fixture' })).toBeVisible()
  await page.getByLabel('Niveau', { exact: true }).selectOption('INFO')
  await expect(page.getByText('Aucun événement pour ce filtre.')).toBeVisible()
  await page.getByRole('button', { name: 'Exécutions plus anciennes' }).click()
  await expect(page.getByRole('button', { name: earlier[29].run_id.slice(0, 10) })).toBeVisible()
  await page.getByRole('button', { name: 'Exécutions plus récentes' }).click()
  await expect(page.getByRole('button', { name: run.run_id.slice(0, 10) })).toBeVisible()
})

test('submits operator jobs with an in-memory credential', async ({ page }) => {
  const credential = 'disposable-test-credential-for-browser'
  const job = {
    id: 'job-1234567',
    request: { action: 'validate' },
    status: 'queued',
    queued_at: '2026-12-09T09:00:00Z',
    retry_of: null,
    result: null,
    error_code: null,
  }
  await page.route('**/api/v1/data/status', (route) => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/v1/instruments', (route) => route.fulfill({ json: instruments }))
  await page.route('**/api/v1/data/operations', (route) => route.fulfill({ status: 503, json: {} }))
  await page.route('**/api/v1/data/runs?*', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/v1/data/quality', (route) => route.fulfill({ json: [] }))
  await page.route('**/api/v1/admin/capabilities', (route) =>
    route.fulfill({ json: { enabled: true } }),
  )
  await page.route('**/api/v1/admin/jobs', (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${credential}`)
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toEqual({ action: 'validate' })
      return route.fulfill({ status: 202, json: job })
    }
    return route.fulfill({ json: [] })
  })
  let policy = {
    provider: 'configured',
    scheduling_enabled: true,
    delay_minutes: 30,
    max_attempts: 3,
    retry_minutes: 15,
    retention_days: null as number | null,
  }
  await page.route('**/api/v1/admin/data-policy', (route) => {
    expect(route.request().headers().authorization).toBe(`Bearer ${credential}`)
    if (route.request().method() === 'PUT') {
      expect(route.request().postDataJSON()).toEqual({
        ...policy,
        provider: 'yfinance',
        retention_days: 60,
      })
      policy = route.request().postDataJSON()
    }
    return route.fulfill({ json: policy })
  })
  await page.goto('/data-operations')
  await page.getByLabel('Jeton opérateur').fill(credential)
  await page.getByRole('button', { name: 'Ouvrir la session' }).click()
  await page.getByLabel('Opération', { exact: true }).selectOption('validate')
  await page.getByRole('button', { name: 'Mettre en file' }).click()
  await expect(page.getByText('Demande job-123456 enregistrée.')).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Jeton opérateur')).toHaveValue('')
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByLabel('Source de collecte')).toHaveCount(0)
  await page.getByLabel('Jeton opérateur').fill(credential)
  await page.getByRole('button', { name: 'Ouvrir la session' }).click()
  await page.getByLabel('Source de collecte').selectOption('yfinance')
  await page.getByLabel('Conservation des instantanés redondants (jours)').fill('60')
  await page.getByRole('button', { name: 'Enregistrer la configuration' }).click()
  await expect(page.getByText('Configuration enregistrée.')).toBeVisible()
  await page.getByRole('button', { name: 'Fermer la session' }).click()
  await expect(page.getByLabel('Jeton opérateur')).toHaveValue('')
  await page.getByLabel('Jeton opérateur').fill(credential)
  await page.getByRole('button', { name: 'Ouvrir la session' }).click()
  await expect(page.getByLabel('Source de collecte')).toHaveValue('yfinance')
  await expect(page.getByLabel('Conservation des instantanés redondants (jours)')).toHaveValue('60')
})
