import { usePresentation } from '../../i18n/presentation'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { OperatorPanel, operatorErrorText, operatorRequest } from './OperatorPanel'

const actions = {
  refresh: 'Actualiser l’instantané',
  refresh_instrument: 'Actualiser un instrument',
  backfill: 'Recharger l’historique',
  validate: 'Revalider l’instantané',
  rebuild: 'Reconstruire depuis Bronze',
} as const

const jobStates: Record<string, string> = {
  queued: 'En attente',
  running: 'En cours',
  success: 'Réussi',
  failed: 'Échec',
  interrupted: 'Interrompu',
}

type Action = keyof typeof actions
type JobRequest = { action: Action; start_date?: string; symbol?: string }
type Job = {
  id: string
  request: JobRequest
  status: string
  queued_at: string
  retry_of: string | null
  result: { snapshot_id?: string; row_count?: number; valid?: boolean } | null
  error_code: string | null
}

export function PipelineAdmin() {
  const { t } = usePresentation()
  return (
    <OperatorPanel title={t('Administration du pipeline')}>
      {(token, close) => <OperatorSession token={token} close={close} />}
    </OperatorPanel>
  )
}

function OperatorSession({ token, close }: { token: string; close: () => void }) {
  const { t } = usePresentation()
  const [action, setAction] = useState<Action>('refresh')
  const sessionId = useId()
  const jobs = useQuery({
    queryKey: ['operator-jobs', sessionId],
    queryFn: () => operatorRequest<Job[]>('jobs', token),
    refetchInterval: 2000,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  })
  const submit = useMutation({
    mutationFn: (operation: JobRequest | string) =>
      typeof operation === 'string'
        ? operatorRequest<Job>(`jobs/${operation}/retry`, token, undefined, 'POST')
        : operatorRequest<Job>('jobs', token, operation, 'POST'),
    onSuccess: () => jobs.refetch(),
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const operation: JobRequest = { action }
    if (action === 'backfill') operation.start_date = String(form.get('backfill-start') ?? '')
    if (action === 'refresh_instrument') operation.symbol = String(form.get('refresh-symbol') ?? '')
    submit.mutate(operation)
  }

  return (
    <>
      <button type="button" className="run-link" onClick={close}>
        {t('Fermer la session')}
      </button>
      {jobs.isError && <p role="alert">{operatorErrorText(jobs.error, t)}</p>}
      {jobs.isSuccess && (
        <>
          <form className="operator-form" onSubmit={handleSubmit}>
            <div className="control-group">
              <label htmlFor="pipeline-action">{t('Opération')}</label>
              <select
                id="pipeline-action"
                value={action}
                onChange={(event) => setAction(event.target.value as Action)}
              >
                {Object.entries(actions).map(([key, label]) => (
                  <option key={key} value={key}>
                    {t(label)}
                  </option>
                ))}
              </select>
            </div>
            {action === 'backfill' && (
              <div className="control-group">
                <label htmlFor="backfill-start">{t('Début du rattrapage')}</label>
                <input id="backfill-start" type="date" name="backfill-start" required />
              </div>
            )}
            {action === 'refresh_instrument' && (
              <div className="control-group">
                <label htmlFor="refresh-symbol">{t('Instrument à actualiser')}</label>
                <select id="refresh-symbol" name="refresh-symbol">
                  {['ENR.DE', 'S92.DE', '^GDAXI', '^STOXX'].map((symbol) => (
                    <option key={symbol}>{symbol}</option>
                  ))}
                </select>
              </div>
            )}
            <button type="submit" className="retry-button" disabled={submit.isPending}>
              {t('Mettre en file')}
            </button>
          </form>
          {submit.isError && <p role="alert">{operatorErrorText(submit.error, t)}</p>}
          {submit.data && (
            <p role="status">
              {t('Demande') + ' '}
              {submit.data.id.slice(0, 10)}
              {' ' + t('enregistrée.')}
            </p>
          )}
          {jobs.data.length > 0 && (
            <div className="table-scroll">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th scope="col">{t('Demande')}</th>
                    <th scope="col">{t('Opération')}</th>
                    <th scope="col">{t('État')}</th>
                    <th scope="col">{t('Résultat')}</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.data.map((job) => (
                    <tr key={job.id}>
                      <th scope="row" title={job.id}>
                        {job.id.slice(0, 10)}
                      </th>
                      <td>
                        {t(actions[job.request.action])}{' '}
                        {job.request.symbol ?? job.request.start_date}
                      </td>
                      <td>{t(jobStates[job.status] ?? job.status)}</td>
                      <td>
                        {job.error_code ??
                          (job.result?.valid
                            ? 'Valide'
                            : (job.result?.snapshot_id?.slice(0, 10) ?? '—'))}
                      </td>
                      <td>
                        {['failed', 'interrupted'].includes(job.status) && (
                          <button
                            type="button"
                            className="run-link"
                            disabled={submit.isPending}
                            onClick={() => submit.mutate(job.id)}
                          >
                            {t('Relancer')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  )
}
