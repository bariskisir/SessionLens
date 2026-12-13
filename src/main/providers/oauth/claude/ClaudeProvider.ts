import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow, WarmupTarget } from '@shared/types'
import { getJsonWithHeaders, HttpError, postFormJson, sendAndDrain } from '../../../net/HttpClient'
import type { AuthStore } from '../../core/FileAuthStore'
import { capitalize, resetDuration } from '../../core/Formatting'
import {
  clampPercent,
  getNumber,
  getRecord,
  getString,
  isRecord,
  readAccessToken,
} from '../../core/Json'
import { OAuthProvider } from '../../core/OAuthProvider'
import type {
  ProviderQueryContext,
  ProviderWarmupResult,
  WarmableProvider,
} from '../../core/Provider'
import type { ClaudeAuth } from './ClaudeAuthStore'

const USAGE_ENDPOINT = 'https://api.anthropic.com/api/oauth/usage'
const REFRESH_ENDPOINT = 'https://platform.claude.com/v1/oauth/token'
const MODELS_ENDPOINT = 'https://api.anthropic.com/v1/models'
const MESSAGES_ENDPOINT = 'https://api.anthropic.com/v1/messages?beta=true'
const OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
const META_BETA = 'oauth-2025-04-20'
const CHAT_BETA = 'claude-code-20250219,oauth-2025-04-20'
const CLAUDE_CODE_USER_AGENT = 'claude-code/2.1.0'
const CLAUDE_SYSTEM_PROMPT = "You are Claude Code, Anthropic's official CLI for Claude."

const readPlanLabel = (tier: string | null | undefined): string | null => {
  if (!tier) return null
  const normalized = tier.trim().toLowerCase()
  if (normalized.includes('max')) return 'Max'
  if (normalized.includes('pro')) return 'Pro'
  if (normalized.includes('team')) return 'Team'
  if (normalized.includes('enterprise')) return 'Enterprise'
  if (normalized.includes('free')) return 'Free'
  if (normalized === 'default_claude_ai') return 'Claude AI'
  return capitalize(normalized)
}

const parseIsoDate = (iso8601: string | null): Date | null => {
  if (!iso8601) return null
  const parsed = new Date(iso8601)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

const buildCliHeaders = (
  accessToken: string,
  beta: string,
  jsonContent: boolean,
): Record<string, string> => ({
  Accept: 'application/json',
  Authorization: `Bearer ${accessToken}`,
  'anthropic-version': '2023-06-01',
  'anthropic-beta': beta,
  'anthropic-dangerous-direct-browser-access': 'true',
  'x-app': 'cli',
  'User-Agent': 'claude-cli (external, cli)',
  ...(jsonContent ? { 'Content-Type': 'application/json' } : {}),
})

const parseFirstModelId = (root: Record<string, unknown>): string | null => {
  const models = root.data
  if (!Array.isArray(models)) return null
  for (const entry of models) {
    if (!isRecord(entry)) continue
    const id = getString(entry, 'id')
    if (id && id.trim() !== '') return id
  }
  return null
}

export class ClaudeProvider extends OAuthProvider<ClaudeAuth> implements WarmableProvider {
  public constructor(private readonly authStore: AuthStore<ClaudeAuth>) {
    super(requireProviderDescriptor('claude'))
  }

  public async warmWindow(
    _target: WarmupTarget,
    context: ProviderQueryContext,
  ): Promise<ProviderWarmupResult> {
    const executed = await this.executeAuthenticated(context, async (auth) => {
      const modelsDoc = await getJsonWithHeaders(
        MODELS_ENDPOINT,
        buildCliHeaders(auth.accessToken, META_BETA, false),
      )
      if (!isRecord(modelsDoc)) {
        throw new HttpError('Claude models response was not a JSON object.')
      }
      const modelId = parseFirstModelId(modelsDoc)
      if (!modelId) {
        throw new HttpError('The dynamic model catalog did not contain a usable model.')
      }

      const payload = {
        model: modelId,
        max_tokens: 128,
        stream: false,
        system: [{ type: 'text', text: CLAUDE_SYSTEM_PROMPT }],
        messages: [{ role: 'user', content: [{ type: 'text', text: '2+2' }] }],
      }

      await sendAndDrain(
        'POST',
        MESSAGES_ENDPOINT,
        payload,
        buildCliHeaders(auth.accessToken, CHAT_BETA, true),
        'Claude window start',
      )
      return { modelId }
    })

    if (!executed) {
      throw new HttpError('Claude credentials were not found.')
    }
    return executed.result
  }

  protected getAuthStore(): AuthStore<ClaudeAuth> {
    return this.authStore
  }

  protected shouldRefresh(auth: ClaudeAuth, now: Date): boolean {
    return (
      Boolean(auth.refreshToken) &&
      (!auth.expiresAt || now.getTime() >= new Date(auth.expiresAt).getTime())
    )
  }

  protected async refreshAuth(auth: ClaudeAuth, now: Date): Promise<ClaudeAuth> {
    if (!auth.refreshToken) return auth
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: auth.refreshToken,
      client_id: OAUTH_CLIENT_ID,
    })
    const document = await postFormJson(REFRESH_ENDPOINT, body)
    const accessToken = readAccessToken(document)
    if (!accessToken) {
      throw new HttpError('Claude token refresh response did not include an access token.')
    }
    const expiresIn = getNumber(document, 'expires_in')
    return {
      accessToken,
      subscriptionType: auth.subscriptionType,
      rateLimitTier: auth.rateLimitTier,
      refreshToken: getString(document, 'refresh_token') ?? auth.refreshToken,
      expiresAt:
        expiresIn !== null
          ? new Date(now.getTime() + expiresIn * 1_000).toISOString()
          : auth.expiresAt,
      scopes: auth.scopes,
    }
  }

  protected async fetchUsage(auth: ClaudeAuth): Promise<unknown> {
    const document = await getJsonWithHeaders(USAGE_ENDPOINT, {
      Authorization: `Bearer ${auth.accessToken}`,
      Accept: 'application/json',
      'anthropic-beta': META_BETA,
      'User-Agent': CLAUDE_CODE_USER_AGENT,
    })
    if (!isRecord(document)) {
      throw new HttpError('Claude usage response was not a JSON object.')
    }
    return document
  }

  protected buildResult(raw: unknown, auth: ClaudeAuth, now: Date): MetricResult {
    if (!isRecord(raw)) {
      throw new HttpError('Claude usage response was not a JSON object.')
    }
    const plan = readPlanLabel(auth.subscriptionType ?? auth.rateLimitTier)
    const session = this.readWindow(raw, 'five_hour', 'Session', now)
    const weekly = this.readWindow(raw, 'seven_day', 'Weekly', now)
    if (!session && !weekly) {
      throw new HttpError('Claude response did not contain usable rate limit windows.')
    }
    const windows: UsageWindow[] = []
    if (session) windows.push(session)
    if (weekly) windows.push(weekly)
    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan,
      windows,
    }
  }

  private readWindow(
    root: Record<string, unknown>,
    propertyName: string,
    label: string,
    now: Date,
  ): UsageWindow | null {
    const windowValue = getRecord(root, propertyName)
    if (!windowValue) return null
    const utilization = getNumber(windowValue, 'utilization')
    if (utilization === null) return null
    const resetTime = parseIsoDate(getString(windowValue, 'resets_at'))
    const resetAfter = resetTime ? resetTime.getTime() - now.getTime() : null
    const resetAt = resetTime?.toISOString() ?? null
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent: clampPercent(utilization),
      resetText: resetAfter !== null ? resetDuration(resetAfter) : null,
      resetAt,
      warmupTarget: {
        key: `${this.id}:default`,
        resetAt,
      },
    }
  }
}
