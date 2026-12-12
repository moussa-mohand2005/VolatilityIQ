import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useEffect, useState } from 'react'
import { version } from '../../../package.json'
import { DataPolicyPanel } from '../data-operations/DataPolicy'
import type { DateFormat, Language, NumberLocale } from '../../i18n/format'
import {
  DEFAULT_ALERT_LIMITS,
  DEFAULT_REGIME_BOUNDARIES,
  WINDOWS,
  type RegimeBoundaries,
  type VolatilityWindow,
} from '../../domain/types'

const periods = [
  [1, '1 mois'],
  [3, '3 mois'],
  [6, '6 mois'],
  [12, '1 an'],
  [36, '3 ans'],
  [60, '5 ans'],
] as const
const ranges = ['Faible', 'Habituel', 'Élevé', 'Exceptionnel']
const factors = [250, 252, 260, 365]

const defaults = {
  symbol: 'ENR.DE',
  horizon: 60,
  window: 20 as VolatilityWindow,
  referenceYears: 5,
  benchmark: 'all',
  theme: 'dark' as 'dark' | 'light',
  boundaries: DEFAULT_REGIME_BOUNDARIES,
  alertLimits: DEFAULT_ALERT_LIMITS,
  reportLanguage: 'fr' as 'fr' | 'en',
  annualizationFactor: 252,
  chartGrid: true,
  language: 'fr' as Language,
  numberLocale: 'fr-FR' as NumberLocale,
  dateFormat: 'locale' as DateFormat,
}
export type Preferences = typeof defaults

function increasing(values: unknown): values is RegimeBoundaries {
  return (
    Array.isArray(values) &&
    values.length === 4 &&
    values.every(
      (value, index) =>
        typeof value === 'number' && value > (index ? values[index - 1] : 0) && value < 100,
    )
  )
}

function validLimit(value: unknown): value is number {
  return typeof value === 'number' && value >= 0.1 && value <= 100
}

export function usePreferences() {
  const [preferences, setPreferences] = useState<Preferences>(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem('volatilityiq-preferences') ?? '{}',
      ) as Partial<Preferences>
      return {
        symbol: ['ENR.DE', 'S92.DE'].includes(saved.symbol ?? '') ? saved.symbol! : defaults.symbol,
        horizon: [1, 3, 6, 12, 36, 60].includes(saved.horizon ?? 0)
          ? saved.horizon!
          : defaults.horizon,
        window: saved.window && WINDOWS.includes(saved.window) ? saved.window : defaults.window,
        referenceYears: [1, 3, 5].includes(saved.referenceYears ?? 0)
          ? saved.referenceYears!
          : defaults.referenceYears,
        benchmark: ['all', '^GDAXI', '^STOXX'].includes(saved.benchmark ?? '')
          ? saved.benchmark!
          : defaults.benchmark,
        theme: saved.theme === 'light' ? saved.theme : defaults.theme,
        boundaries: increasing(saved.boundaries) ? saved.boundaries : defaults.boundaries,
        alertLimits:
          validLimit(saved.alertLimits?.percentile) && validLimit(saved.alertLimits?.robust)
            ? saved.alertLimits
            : defaults.alertLimits,
        reportLanguage:
          saved.reportLanguage === 'en' ? saved.reportLanguage : defaults.reportLanguage,
        annualizationFactor:
          factors.find((factor) => factor === saved.annualizationFactor) ??
          defaults.annualizationFactor,
        chartGrid: saved.chartGrid !== false,
        language: saved.language === 'en' ? 'en' : 'fr',
        numberLocale:
          saved.numberLocale === 'en-GB' || saved.numberLocale === 'en-US'
            ? saved.numberLocale
            : 'fr-FR',
        dateFormat: saved.dateFormat === 'iso' ? 'iso' : 'locale',
      }
    } catch {
      return defaults
    }
  })
  useEffect(() => {
    document.documentElement.dataset.theme = preferences.theme
    document.documentElement.dataset.chartGrid = preferences.chartGrid ? 'show' : 'hide'
    document.documentElement.lang = preferences.language
    try {
      localStorage.setItem('volatilityiq-preferences', JSON.stringify(preferences))
    } catch {
      // In a private browser session, preferences remain in memory.
    }
  }, [preferences])
  return { preferences, setPreferences }
}

export function SettingsPage({
  preferences,
  update,
}: {
  preferences: Preferences
  update: (value: Partial<Preferences>) => void
}) {
  const { t } = usePresentation()
  const [riskStatus, setRiskStatus] = useState<'invalid' | 'saved' | null>(null)
  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Apparence')}</h2>
        <div className="controls">
          <div className="control-group">
            <label htmlFor="interface-language">{t('Langue de l’interface')}</label>
            <select
              id="interface-language"
              value={preferences.language}
              onChange={(event) => update({ language: event.target.value === 'en' ? 'en' : 'fr' })}
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="number-format">{t('Format des nombres')}</label>
            <select
              id="number-format"
              value={preferences.numberLocale}
              onChange={(event) => update({ numberLocale: event.target.value as NumberLocale })}
            >
              <option value="fr-FR">1 234,56</option>
              <option value="en-GB">1,234.56</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="date-format">{t('Format des dates')}</label>
            <select
              id="date-format"
              value={preferences.dateFormat}
              onChange={(event) =>
                update({ dateFormat: event.target.value === 'iso' ? 'iso' : 'locale' })
              }
            >
              <option value="locale">{t('Selon la langue')}</option>
              <option value="iso">{t('ISO (AAAA-MM-JJ)')}</option>
            </select>
          </div>
        </div>
        <div className="control-group">
          <label htmlFor="theme">{t('Thème')}</label>
          <select
            id="theme"
            value={preferences.theme}
            onChange={(event) =>
              update({ theme: event.target.value === 'light' ? 'light' : 'dark' })
            }
          >
            <option value="dark">{t('Sombre')}</option>
            <option value="light">{t('Clair')}</option>
          </select>
        </div>
        <div className="control-group">
          <label htmlFor="default-report-language">{t('Langue des rapports par défaut')}</label>
          <select
            id="default-report-language"
            value={preferences.reportLanguage}
            onChange={(event) =>
              update({ reportLanguage: event.target.value === 'en' ? 'en' : 'fr' })
            }
          >
            <option value="fr">Français</option>
            <option value="en">English</option>
          </select>
        </div>
        <label className="chart-grid-toggle">
          <input
            type="checkbox"
            checked={preferences.chartGrid}
            onChange={(event) => update({ chartGrid: event.target.checked })}
          />
          {t('Afficher la grille des graphiques')}
        </label>
      </article>
      <article className="panel">
        <h2>{t('Préférences d’analyse')}</h2>
        <p className="analysis-note">
          {t('Les filtres enregistrés s’appliquent lors de la prochaine ouverture.')}
        </p>
        <div className="controls">
          <div className="control-group">
            <label htmlFor="default-symbol">{t('Instrument par défaut')}</label>
            <select
              id="default-symbol"
              value={preferences.symbol}
              onChange={(event) => update({ symbol: event.target.value })}
            >
              <option value="ENR.DE">Siemens Energy</option>
              <option value="S92.DE">SMA Solar Technology</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="default-period">{t('Période d’analyse par défaut')}</label>
            <select
              id="default-period"
              value={preferences.horizon}
              onChange={(event) => update({ horizon: Number(event.target.value) })}
            >
              {periods.map(([months, title]) => (
                <option key={months} value={months}>
                  {t(title)}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="default-benchmark">{t('Indice de référence par défaut')}</label>
            <select
              id="default-benchmark"
              value={preferences.benchmark}
              onChange={(event) => update({ benchmark: event.target.value })}
            >
              <option value="all">{t('DAX et STOXX Europe 600')}</option>
              <option value="^GDAXI">DAX</option>
              <option value="^STOXX">STOXX Europe 600</option>
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="default-window">{t('Fenêtre par défaut')}</label>
            <select
              id="default-window"
              value={preferences.window}
              onChange={(event) =>
                update({ window: Number(event.target.value) as VolatilityWindow })
              }
            >
              {WINDOWS.map((window) => (
                <option value={window} key={window}>
                  {window}
                  {' ' + t('séances')}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="default-reference">{t('Référence par défaut')}</label>
            <select
              id="default-reference"
              value={preferences.referenceYears}
              onChange={(event) => update({ referenceYears: Number(event.target.value) })}
            >
              {[1, 3, 5].map((years) => (
                <option value={years} key={years}>
                  {years}
                  {' ' + t('an(s)')}
                </option>
              ))}
            </select>
          </div>
          <div className="control-group">
            <label htmlFor="annualization-factor">{t('Séances par an')}</label>
            <select
              id="annualization-factor"
              value={preferences.annualizationFactor}
              onChange={(event) => update({ annualizationFactor: Number(event.target.value) })}
            >
              {factors.map((factor) => (
                <option key={factor} value={factor}>
                  {factor}
                </option>
              ))}
            </select>
          </div>
        </div>
      </article>
      <article className="panel">
        <h2>{t('Seuils de risque')}</h2>
        <form
          className="page-stack"
          onSubmit={(event) => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            const boundaries = ranges.map((_, index) => Number(fields.get(`boundary-${index}`)))
            const percentile = Number(fields.get('alert-percentile'))
            const robust = Number(fields.get('alert-robust'))
            if (!increasing(boundaries) || !validLimit(percentile) || !validLimit(robust)) {
              setRiskStatus('invalid')
              return
            }
            update({ boundaries, alertLimits: { percentile, robust } })
            setRiskStatus('saved')
          }}
          onChange={() => setRiskStatus(null)}
        >
          <div className="controls">
            {ranges.map((label, index) => (
              <div className="control-group" key={t(label)}>
                <label htmlFor={`boundary-${index}`}>
                  {label}
                  {' ' + t('à partir du percentile')}
                </label>
                <input
                  type="number"
                  id={`boundary-${index}`}
                  name={`boundary-${index}`}
                  min="0.1"
                  max="99.9"
                  step="0.1"
                  defaultValue={preferences.boundaries[index]}
                  required
                />
              </div>
            ))}
          </div>
          <div className="operator-form">
            <div className="control-group">
              <label htmlFor="alert-percentile">{t('Alerte percentile')}</label>
              <input
                type="number"
                id="alert-percentile"
                name="alert-percentile"
                min="0.1"
                max="100"
                step="0.1"
                defaultValue={preferences.alertLimits.percentile}
                required
              />
            </div>
            <div className="control-group">
              <label htmlFor="alert-robust">{t('Alerte Z robuste')}</label>
              <input
                type="number"
                id="alert-robust"
                name="alert-robust"
                min="0.1"
                max="100"
                step="0.1"
                defaultValue={preferences.alertLimits.robust}
                required
              />
            </div>
            <button className="retry-button" type="submit">
              {t('Enregistrer les seuils')}
            </button>
          </div>
          {riskStatus === 'invalid' && (
            <p role="alert">{t('Les quatre limites de régime doivent être croissantes.')}</p>
          )}
          {riskStatus === 'saved' && <p role="status">{t('Seuils enregistrés.')}</p>}
        </form>
      </article>
      <DataPolicyPanel />
      <article className="panel">
        <h2>{t('À propos de VolatilityIQ')}</h2>
        <p>
          Version {version}
          {' ' + t('· React, FastAPI, DuckDB et dbt.')}
        </p>
        <a href="/methodology">{t('Méthodologie financière')}</a>
        {' · '}
        <a href={apiUrl('/api/v1/openapi.json')}>{t('Schéma de l’API')}</a>
      </article>
    </section>
  )
}
