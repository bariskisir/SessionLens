import { HttpError } from '../../net/HttpClient'

export const isAuthenticationFailure = (error: unknown): boolean =>
  error instanceof HttpError &&
  (error.statusCode === 401 ||
    error.statusCode === 403 ||
    error.message.includes('HTTP 401') ||
    error.message.includes('HTTP 403'))

const hasRefreshToken = <TAuth>(auth: TAuth): boolean => {
  const refreshToken = (auth as { refreshToken?: string | null }).refreshToken
  return Boolean(refreshToken && refreshToken.trim() !== '')
}

export const executeOAuthFlow = async <TAuth, TResult>({
  auth,
  allowRefresh,
  readLatestAuth,
  shouldRefresh,
  refresh,
  execute,
}: {
  auth: TAuth
  allowRefresh: boolean
  readLatestAuth: () => Promise<TAuth | null>
  shouldRefresh: (auth: TAuth) => boolean
  refresh: (auth: TAuth) => Promise<TAuth>
  execute: (auth: TAuth) => Promise<TResult>
}): Promise<{ auth: TAuth; result: TResult }> => {
  if (!allowRefresh) {
    return { auth, result: await execute(auth) }
  }

  let current = (await readLatestAuth()) ?? auth
  if (shouldRefresh(current)) current = await refresh(current)

  try {
    return { auth: current, result: await execute(current) }
  } catch (error) {
    if (isAuthenticationFailure(error) && hasRefreshToken(current)) {
      const refreshed = await refresh(current)
      return { auth: refreshed, result: await execute(refreshed) }
    }
    throw error
  }
}
