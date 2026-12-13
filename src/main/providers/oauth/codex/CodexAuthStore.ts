import { homedir } from 'node:os'
import { join } from 'node:path'
import { FileAuthStore } from '../../core/FileAuthStore'
import { isRecord } from '../../core/Json'

export interface CodexAuth {
  accessToken: string
  accountId?: string | null | undefined
  refreshToken?: string | null | undefined
  idToken?: string | null | undefined
  lastRefresh?: string | null | undefined
}

const defaultAuthFilePath = (): string => join(homedir(), '.codex', 'auth.json')

const formatLastRefresh = (value: Date): string => {
  const iso = value.toISOString()
  const fractional = (value.getMilliseconds() * 10_000).toString().padStart(7, '0')
  return `${iso.slice(0, 19)}.${fractional}Z`
}

export class CodexAuthStore extends FileAuthStore<CodexAuth> {
  public constructor(authFilePath = defaultAuthFilePath()) {
    super(authFilePath)
  }

  protected extractAuth(root: Record<string, unknown>): CodexAuth | null {
    const tokenSource = isRecord(root.tokens) ? root.tokens : root
    const accessToken =
      typeof tokenSource.access_token === 'string' ? tokenSource.access_token : null
    if (!accessToken) return null
    return {
      accessToken,
      accountId: typeof tokenSource.account_id === 'string' ? tokenSource.account_id : null,
      refreshToken:
        typeof tokenSource.refresh_token === 'string' ? tokenSource.refresh_token : null,
      idToken: typeof tokenSource.id_token === 'string' ? tokenSource.id_token : null,
      lastRefresh: typeof root.last_refresh === 'string' ? root.last_refresh : null,
    }
  }

  protected mergeAuth(root: Record<string, unknown>, auth: CodexAuth): Record<string, unknown> {
    const tokens = isRecord(root.tokens) ? { ...root.tokens } : {}
    tokens.access_token = auth.accessToken
    if (auth.refreshToken) tokens.refresh_token = auth.refreshToken
    if (auth.idToken) tokens.id_token = auth.idToken
    if (auth.accountId) tokens.account_id = auth.accountId
    return {
      ...root,
      tokens,
      last_refresh: formatLastRefresh(auth.lastRefresh ? new Date(auth.lastRefresh) : new Date()),
    }
  }
}
