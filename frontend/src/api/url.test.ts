import { afterEach, expect, it, vi } from 'vitest'
import { apiUrl } from './url'

afterEach(() => {
  vi.unstubAllEnvs()
})

it('keeps API paths relative when no external origin is configured', () => {
  vi.stubEnv('VITE_API_BASE_URL', '')

  expect(apiUrl('/api/v1/data/status')).toBe('/api/v1/data/status')
})

it('uses the configured base for requests, report downloads and chart images', () => {
  vi.stubEnv('VITE_API_BASE_URL', ' https://market.example/base/ ')

  expect(apiUrl('/api/v1/analytics/%5EGDAXI?window=20')).toBe(
    'https://market.example/base/api/v1/analytics/%5EGDAXI?window=20',
  )
  expect(apiUrl('/api/v1/reports/report-id/export/csv')).toBe(
    'https://market.example/base/api/v1/reports/report-id/export/csv',
  )
  expect(apiUrl('/api/v1/reports/report-id/chart')).toBe(
    'https://market.example/base/api/v1/reports/report-id/chart',
  )
})
