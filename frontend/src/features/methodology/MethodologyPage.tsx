import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'

export function MethodologyPage() {
  const { t } = usePresentation()
  return (
    <section className="page-stack">
      <article className="panel">
        <h2>{t('Mesures financières')}</h2>
        <dl className="method-definitions">
          <div>
            <dt>{t('Rendement quotidien')}</dt>
            <dd>
              {t(
                'rₜ = ln(Pₜ / Pₜ₋₁), où P est la clôture ajustée. Un jour de bourse manquant invalide les rendements adjacents.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Volatilité réalisée')}</dt>
            <dd>
              {t(
                'Écart-type corrigé des n rendements de la fenêtre, multiplié par la racine du nombre de séances par an (252 par défaut). Les fenêtres incomplètes restent indisponibles.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Percentile et score Z')}</dt>
            <dd>
              {t(
                'Le percentile attribue un demi-rang aux égalités. Le score Z divise l’écart à la moyenne par l’écart-type historique. La référence exclut la séance évaluée.',
              )}
            </dd>
          </div>
          <div>
            <dt>EWMA</dt>
            <dd>
              {t(
                'σ²ₜ = 0,94 × σ²ₜ₋₁ + 0,06 × rₜ². Initialisation par la moyenne des carrés sur la fenêtre, puis annualisation selon le nombre de séances par an.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Parkinson et Garman–Klass')}</dt>
            <dd>
              {t(
                'Parkinson moyenne ln(H/L)² / (4 ln 2). Garman–Klass moyenne ½ ln(H/L)² − (2 ln 2 − 1) ln(C/O)². Les racines des variances annualisées ignorent les sauts entre séances.',
              )}
            </dd>
          </div>
          <div>
            <dt>{t('Repli')}</dt>
            <dd>
              {t(
                'Clôture ajustée divisée par son sommet courant sur la période affichée, moins un. Le repli maximal est le minimum de cette série.',
              )}
            </dd>
          </div>
        </dl>
      </article>
      <article className="panel">
        <h2>{t('Seuils et limites')}</h2>
        <p className="analysis-note">
          {t(
            'Par défaut, très faible sous P10, faible de P10 à P25 exclu, habituel de P25 à P75 exclu, élevé de P75 à P90 exclu, exceptionnel à partir de P90.',
          )}
        </p>
        <p className="analysis-note">
          {t(
            'Les seuils sont descriptifs. Les fenêtres se recouvrent, et la volatilité passée ne prédit pas la volatilité future. Les observations peuvent être incomplètes ou retardées.',
          )}
        </p>
      </article>
      <article className="panel">
        <h2>{t('Sources et architecture')}</h2>
        <p className="analysis-note">
          {t(
            'Yahoo Finance via yfinance. Les séries synthétiques de démonstration sont identifiées dans l’interface. Les indices sont échantillonnés sur les séances Xetra pour les comparaisons.',
          )}
        </p>
        <p className="analysis-note">
          {t(
            'Extraction → Parquet bronze → normalisation et contrôle Pandera → Parquet silver → calculs gold → DuckDB → FastAPI.',
          )}
        </p>
        <a href={apiUrl('/api/v1/openapi.json')}>{t('Schéma de l’API')}</a>
      </article>
    </section>
  )
}
