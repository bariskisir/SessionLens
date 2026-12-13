import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow, WarmupTarget } from '@shared/types'
import { getJsonWithHeaders, HttpError, postFormJson, sendAndDrain } from '../../../net/HttpClient'
import type { AuthStore } from '../../core/FileAuthStore'
import { capitalize, formatDayMonth, resetDuration } from '../../core/Formatting'
import {
  clampPercent,
  getArray,
  getBoolean,
  getNumber,
  getRecord,
  getString,
  isRecord,
  parseEpoch,
  readAccessToken,
} from '../../core/Json'
import { OAuthProvider } from '../../core/OAuthProvider'
import type {
  ProviderQueryContext,
  ProviderWarmupResult,
  WarmableProvider,
} from '../../core/Provider'
import type { CodexAuth } from './CodexAuthStore'

const USAGE_ENDPOINT = 'https://chatgpt.com/backend-api/wham/usage'
const RESET_CREDITS_ENDPOINT = 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits'
const REFRESH_ENDPOINT = 'https://auth.openai.com/oauth/token'
const MODELS_ENDPOINT = 'https://chatgpt.com/backend-api/codex/models'
const RESPONSES_ENDPOINT = 'https://chatgpt.com/backend-api/codex/responses'
const LATEST_CLI_ENDPOINT = 'https://registry.npmjs.org/@openai/codex/latest'
const OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
const REFRESH_INTERVAL_MS = 8 * 24 * 60 * 60 * 1_000

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  plus: 'Plus',
  pro: 'Pro',
  pro_lite: 'Pro Lite',
  prolite: 'Pro Lite',
  'pro-lite': 'Pro Lite',
  go: 'Go',
  team: 'Team',
  business: 'Business',
  enterprise: 'Enterprise',
  education: 'Education',
  edu: 'Education',
  guest: 'Guest',
}

interface CodexDynamicModel {
  id: string
  hidden: boolean
  reasoningLevels: string[]
}

const readPlanLabel = (planType: string | null): string | null => {
  if (!planType) return null
  const normalized = planType.toLowerCase()
  return PLAN_LABELS[normalized] ?? capitalize(normalized)
}

const getRateLimit = (root: Record<string, unknown>): Record<string, unknown> => {
  const rateLimit = getRecord(root, 'rate_limit')
  if (rateLimit) return rateLimit
  const additional = getArray(root, 'additional_rate_limits')
  if (additional) {
    for (const item of additional) {
      const nested = getRecord(item, 'rate_limit')
      if (nested) return nested
    }
  }
  throw new HttpError('Codex response did not contain rate_limit.')
}

const readResetNotice = (root: Record<string, unknown>, now: Date): string | null => {
  const resetCredits = getRecord(root, 'rate_limit_reset_credits')
  if (!resetCredits) return null
  const availableCount = getNumber(resetCredits, 'available_count')
  if (availableCount === null || availableCount <= 0 || availableCount % 1 !== 0) return null
  const countLabel = availableCount === 1 ? '1 reset' : `${availableCount} resets`
  const credits = getArray(resetCredits, 'credits')
  let nearest: Date | null = null
  if (credits) {
    for (const credit of credits) {
      if ((getString(credit, 'status') ?? '').toLowerCase() !== 'available') continue
      const expiresAt = getString(credit, 'expires_at')
      if (!expiresAt) continue
      const parsed = new Date(expiresAt)
      if (Number.isNaN(parsed.getTime())) continue
      if (parsed.getTime() > now.getTime() && (nearest === null || parsed < nearest)) {
        nearest = parsed
      }
    }
  }
  return nearest === null ? countLabel : `${countLabel} expires ${formatDayMonth(nearest)}`
}

const mergeResetCreditDetails = (root: Record<string, unknown>, document: unknown): void => {
  if (!isRecord(document)) return
  const rows = getArray(document, 'credits')
  const count = getNumber(document, 'available_count')
  if ((rows === null || rows.length === 0) && (count === null || count <= 0)) return
  const existing = getRecord(root, 'rate_limit_reset_credits')
  if (existing) {
    if (rows !== null && rows.length > 0) existing.credits = rows
    if (count !== null && count > 0) existing.available_count = count
  } else if (count !== null && count > 0) {
    root.rate_limit_reset_credits = { available_count: count, ...(rows ? { credits: rows } : {}) }
  } else if (rows !== null && rows.length > 0) {
    root.rate_limit_reset_credits = { available_count: rows.length, credits: rows }
  }
}

const buildHeaders = (
  accessToken: string,
  accountId: string | null | undefined,
  accept: string,
  experimentalResponses: boolean,
): Record<string, string> => ({
  Accept: accept,
  Authorization: `Bearer ${accessToken}`,
  originator: 'codex_cli_rs',
  'User-Agent': 'SessionLens',
  ...(experimentalResponses ? { 'OpenAI-Beta': 'responses=experimental' } : {}),
  ...(accountId ? { 'ChatGPT-Account-Id': accountId } : {}),
})

const effortRank = (value: string): number => {
  switch (value.toLowerCase()) {
    case 'none':
      return 0
    case 'minimal':
      return 1
    case 'low':
      return 2
    case 'medium':
      return 3
    case 'high':
      return 4
    case 'xhigh':
      return 5
    case 'max':
      return 6
    default:
      return 10
  }
}

const parseCodexModels = (root: Record<string, unknown>): CodexDynamicModel[] => {
  const models = root.models
  if (!Array.isArray(models)) return []
  const parsed: CodexDynamicModel[] = []
  for (const entry of models) {
    if (!isRecord(entry)) continue
    const id = getString(entry, 'slug', 'model', 'id') ?? ''
    if (id === '') continue
    const reasoning = Array.isArray(entry.supported_reasoning_levels)
      ? entry.supported_reasoning_levels
          .map((level) => (isRecord(level) ? getString(level, 'effort') : null))
          .filter((value): value is string => Boolean(value))
      : []
    const hidden = getBoolean(entry, 'hidden') || getString(entry, 'visibility') === 'hide'
    parsed.push({ id, hidden, reasoningLevels: reasoning })
  }
  return parsed
}

export class CodexProvider extends OAuthProvider<CodexAuth> implements WarmableProvider {
  public constructor(private readonly authStore: AuthStore<CodexAuth>) {
    super(requireProviderDescriptor('codex'))
  }

  public async warmWindow(
    _target: WarmupTarget,
    context: ProviderQueryContext,
  ): Promise<ProviderWarmupResult> {
    const executed = await this.executeAuthenticated(context, async (auth) => {
      const version = await this.tryGetCliVersion()
      const modelsUrl = version
        ? `${MODELS_ENDPOINT}?client_version=${encodeURIComponent(version)}`
        : MODELS_ENDPOINT
      const modelsDoc = await getJsonWithHeaders(
        modelsUrl,
        buildHeaders(auth.accessToken, auth.accountId, 'application/json', false),
      )
      if (!isRecord(modelsDoc)) {
        throw new HttpError('Codex models response was not a JSON object.')
      }
      const model = parseCodexModels(modelsDoc).find((candidate) => !candidate.hidden)
      if (!model) {
        throw new HttpError('The dynamic model catalog did not contain a usable model.')
      }

      const payload: Record<string, unknown> = {
        model: model.id,
        input: [
          {
            type: 'message',
            role: 'user',
            content: [{ type: 'input_text', text: '2+2' }],
          },
        ],
        stream: true,
        store: false,
        instructions: '.',
        text: { verbosity: 'low' },
      }
      const effort = [...model.reasoningLevels].sort((a, b) => effortRank(a) - effortRank(b))[0]
      if (effort) payload.reasoning = { effort, summary: 'auto' }

      await sendAndDrain(
        'POST',
        RESPONSES_ENDPOINT,
        payload,
        buildHeaders(auth.accessToken, auth.accountId, 'text/event-stream', true),
        'Codex window start',
      )
      return { modelId: model.id }
    })

    if (!executed) {
      throw new HttpError('Codex credentials were not found.')
    }
    return executed.result
  }

  protected getAuthStore(): AuthStore<CodexAuth> {
    return this.authStore
  }

  protected shouldRefresh(auth: CodexAuth, now: Date): boolean {
    return (
      Boolean(auth.refreshToken) &&
      (!auth.lastRefresh ||
        now.getTime() - new Date(auth.lastRefresh).getTime() > REFRESH_INTERVAL_MS)
    )
  }

  protected async refreshAuth(auth: CodexAuth, now: Date): Promise<CodexAuth> {
    if (!auth.refreshToken) return auth
    const body = new URLSearchParams({
      client_id: OAUTH_CLIENT_ID,
      grant_type: 'refresh_token',
      refresh_token: auth.refreshToken,
      scope: 'openid profile email',
    })
    const document = await postFormJson(REFRESH_ENDPOINT, body)
    return {
      accessToken: readAccessToken(document) ?? auth.accessToken,
      accountId: auth.accountId,
      refreshToken: getString(document, 'refresh_token') ?? auth.refreshToken,
      idToken: getString(document, 'id_token') ?? auth.idToken,
      lastRefresh: now.toISOString(),
    }
  }

  protected async fetchUsage(auth: CodexAuth): Promise<unknown> {
    const headers = buildHeaders(auth.accessToken, auth.accountId, 'application/json', false)
    const [document, resetCredits] = await Promise.all([
      getJsonWithHeaders(USAGE_ENDPOINT, headers),
      getJsonWithHeaders(RESET_CREDITS_ENDPOINT, headers).catch(() => null),
    ])
    if (!isRecord(document)) {
      throw new HttpError('Codex usage response was not a JSON object.')
    }
    mergeResetCreditDetails(document, resetCredits)
    return document
  }

  protected buildResult(raw: unknown, _auth: CodexAuth, now: Date): MetricResult {
    if (!isRecord(raw)) {
      throw new HttpError('Codex usage response was not a JSON object.')
    }
    const plan = readPlanLabel(getString(raw, 'plan_type'))
    const rateLimit = getRateLimit(raw)
    const session = this.readWindow(rateLimit, 'primary_window', 'Session', now)
    const weekly = this.readWindow(rateLimit, 'secondary_window', 'Weekly', now)
    if (!session && !weekly) {
      throw new HttpError('Codex response did not contain usable rate limit windows.')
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
      notice: readResetNotice(raw, now),
    }
  }

  private readWindow(
    rateLimit: Record<string, unknown>,
    propertyName: string,
    label: string,
    now: Date,
  ): UsageWindow | null {
    const windowValue = getRecord(rateLimit, propertyName)
    if (!windowValue) return null
    const usedPercent = getNumber(windowValue, 'used_percent')
    const resetAtEpoch = getNumber(windowValue, 'reset_at')
    if (usedPercent === null || resetAtEpoch === null) return null
    const resetTime = parseEpoch(resetAtEpoch)
    const resetAt = resetTime.toISOString()
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent: clampPercent(usedPercent),
      resetText: resetDuration(resetTime.getTime() - now.getTime()),
      resetAt,
      warmupTarget: {
        key: `${this.id}:default`,
        resetAt,
      },
    }
  }

  private async tryGetCliVersion(): Promise<string | null> {
    try {
      const document = await getJsonWithHeaders(LATEST_CLI_ENDPOINT, {
        Accept: 'application/json',
      })
      return getString(document, 'version')
    } catch {
      return null
    }
  }
}
