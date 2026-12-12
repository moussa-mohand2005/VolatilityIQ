import { usePresentation } from '../../i18n/presentation'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { OperatorPanel, operatorErrorText, operatorRequest } from './OperatorPanel'

type Policy = {
  provider: 'configured' | 'yfinance' | 'synthetic_fixture'
  scheduling_enabled: boolean
  delay_minutes: number
  max_attempts: number
  retry_minutes: number
  retention_days: number | null
}

const numericFields = [
  { key: 'delay_minutes', label: 'Minutes après la clôture', min: 0, max: 720 },
  { key: 'max_attempts', label: 'Tentatives par séance', min: 1, max: 10 },
  { key: 'retry_minutes', label: 'Minutes entre les tentatives', min: 1, max: 120 },
  {
    key: 'retention_days',
    label: 'Conservation des instantanés redondants (jours)',
    min: 1,
    max: 3650,
  },
] as const

export function DataPolicyPanel() {
  const { t } = usePresentation()
  return (
    <OperatorPanel
      title={t('Configuration des données')}
      unavailable={
        <p className="analysis-note">{t('Accès réservé à l’administrateur du pipeline.')}</p>
      }
    >
      {(token, close) => <PolicySession token={token} close={close} />}
    </OperatorPanel>
  )
}

function PolicySession({ token, close }: { token: string; close: () => void }) {
  const { t } = usePresentation()
  const id = useId()
  const policy = useQuery({
    queryKey: ['operator-data-policy', id],
    queryFn: () => operatorRequest<Policy>('data-policy', token),
    retry: false,
    gcTime: 0,
  })
  const update = useMutation({
    mutationFn: (next: Policy) => operatorRequest<Policy>('data-policy', token, next, 'PUT'),
    onSuccess: () => policy.refetch(),
  })
  return (
    <>
      <button type="button" className="run-link" onClick={close}>
        {t('Fermer la session')}
      </button>
      {policy.isPending && <p role="status">{t('Lecture de la configuration…')}</p>}
      {policy.isError && <p role="alert">{operatorErrorText(policy.error, t)}</p>}
      {policy.data && (
        <form
          className="page-stack"
          onChange={() => update.reset()}
          onSubmit={(event) => {
            event.preventDefault()
            const fields = new FormData(event.currentTarget)
            const retention = fields.get('retention_days')
            update.mutate({
              provider: fields.get('provider') as Policy['provider'],
              scheduling_enabled: fields.get('scheduling_enabled') === 'on',
              delay_minutes: Number(fields.get('delay_minutes')),
              max_attempts: Number(fields.get('max_attempts')),
              retry_minutes: Number(fields.get('retry_minutes')),
              retention_days: retention ? Number(retention) : null,
            })
          }}
        >
          <fieldset disabled={update.isPending}>
            <div className="controls">
              <div className="control-group">
                <label htmlFor={`${id}-provider`}>{t('Source de collecte')}</label>
                <select id={`${id}-provider`} name="provider" defaultValue={policy.data.provider}>
                  <option value="configured">{t('Source du déploiement')}</option>
                  <option value="yfinance">Yahoo Finance</option>
                  <option value="synthetic_fixture">{t('Démonstration synthétique')}</option>
                </select>
              </div>
              {numericFields.map(({ key, label, min, max }) => (
                <div className="control-group" key={key}>
                  <label htmlFor={`${id}-${key}`}>{t(label)}</label>
                  <input
                    type="number"
                    id={`${id}-${key}`}
                    name={key}
                    min={min}
                    max={max}
                    required={key !== 'retention_days'}
                    defaultValue={policy.data[key] ?? ''}
                    placeholder={key === 'retention_days' ? t('Illimitée') : undefined}
                  />
                </div>
              ))}
            </div>
            <label className="chart-grid-toggle">
              <input
                type="checkbox"
                name="scheduling_enabled"
                defaultChecked={policy.data.scheduling_enabled}
              />
              {t('Collecter après chaque séance Xetra')}
            </label>
            <p className="analysis-note">
              {t(
                'Après une publication réussie, les instantanés redondants arrivés à échéance sont supprimés. Les instantanés de Regime Monitor et les publications courante et précédente sont conservés.',
              )}
            </p>
            <button type="submit" className="retry-button">
              {t('Enregistrer la configuration')}
            </button>
          </fieldset>
          {update.isSuccess && <p role="status">{t('Configuration enregistrée.')}</p>}
          {update.isError && <p role="alert">{operatorErrorText(update.error, t)}</p>}
        </form>
      )}
    </>
  )
}
