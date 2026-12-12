import { apiUrl } from '../../api/url'
import { usePresentation } from '../../i18n/presentation'
import { useQuery } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'

class OperatorRequestError extends Error {
  constructor(readonly status: number) {
    super('Opération indisponible (HTTP {status}).')
  }
}

export function operatorErrorText(error: Error, t: ReturnType<typeof usePresentation>['t']) {
  return error instanceof OperatorRequestError
    ? t(error.message, { status: error.status })
    : t(error.message)
}

export async function operatorRequest<T>(
  path: string,
  token?: string,
  body?: unknown,
  method = 'GET',
): Promise<T> {
  const headers = new Headers()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  const response = await fetch(apiUrl(`/api/v1/admin/${path}`), {
    headers,
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  if (!response.ok) {
    if (response.status === 401) throw new Error('Jeton opérateur invalide.')
    if (response.status === 422) throw new Error('Vérifiez les paramètres de l’opération.')
    throw new OperatorRequestError(response.status)
  }
  return (await response.json()) as T
}

export function OperatorPanel({
  title,
  unavailable,
  children,
}: {
  title: string
  unavailable?: ReactNode
  children: (token: string, close: () => void) => ReactNode
}) {
  const { t } = usePresentation()
  const [token, setToken] = useState('')
  const tokenId = useId()
  const capability = useQuery({
    queryKey: ['operator-capability'],
    queryFn: () => operatorRequest<{ enabled: boolean }>('capabilities'),
    retry: false,
  })
  if (!capability.data?.enabled && (capability.isPending || !unavailable)) return null
  return (
    <article className="panel">
      <h2>{t(title)}</h2>
      {capability.data?.enabled ? (
        token ? (
          children(token, () => setToken(''))
        ) : (
          <form
            className="operator-form"
            onSubmit={(event) => {
              event.preventDefault()
              const value = new FormData(event.currentTarget).get('operator-token')
              if (typeof value === 'string' && value) setToken(value)
              event.currentTarget.reset()
            }}
          >
            <div className="control-group">
              <label htmlFor={tokenId}>{t('Jeton opérateur')}</label>
              <input
                id={tokenId}
                type="password"
                name="operator-token"
                autoComplete="off"
                required
              />
            </div>
            <button type="submit" className="retry-button">
              {t('Ouvrir la session')}
            </button>
          </form>
        )
      ) : (
        unavailable
      )}
    </article>
  )
}
