import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { capitalize, resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, getRecord, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const SUBSCRIPTION_ENDPOINT = 'https://api.commandcode.ai/alpha/billing/subscriptions'
const CREDITS_ENDPOINT = 'https://api.commandcode.ai/alpha/billing/credits'

const PLAN_LABELS: Record<string, string> = {
  'individual-go': 'Go',
  individual: 'Individual',
  pro: 'Pro',
  team: 'Team',
  enterprise: 'Enterprise',
  free: 'Free',
}

const readPlanLabel = (planId: string | null): string | null => {
  if (!planId || planId.trim() === '') return null
  const normalized = planId.trim().toLowerCase()
  return PLAN_LABELS[normalized] ?? capitalize(normalized)
}

export class CommandCodeProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('commandcode'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const [subscriptionDocument, creditsDocument] = await Promise.all([
      getJsonWithBearer(SUBSCRIPTION_ENDPOINT, apiKey).catch(() => null),
      getJsonWithBearer(CREDITS_ENDPOINT, apiKey),
    ])

    let plan: string | null = null
    if (isRecord(subscriptionDocument)) {
      const data = getRecord(subscriptionDocument, 'data')
      if (data) plan = readPlanLabel(getString(data, 'planId'))
    }

    if (!isRecord(creditsDocument)) {
      throw new HttpError('Command Code credits response was not a JSON object.')
    }
    const windowLimits = getRecord(creditsDocument, 'windowLimits')
    const session = this.readWindow(windowLimits, 'fiveHour', 'Session', context.now)
    const weekly = this.readWindow(windowLimits, 'weekly', 'Weekly', context.now)
    const windows: UsageWindow[] = []
    if (session) windows.push(session)
    if (weekly) windows.push(weekly)
    if (windows.length === 0) {
      throw new HttpError('Command Code response did not contain usable rate limit windows.')
    }
    return { kind: 'metric', providerId: this.id, providerName: this.name, plan, windows }
  }

  private readWindow(
    windowLimits: Record<string, unknown> | null,
    key: string,
    label: string,
    now: Date,
  ): UsageWindow | null {
    const window = windowLimits ? getRecord(windowLimits, key) : null
    if (!window) return null
    const used = getNumber(window, 'used') ?? 0
    const cap = getNumber(window, 'cap') ?? 0
    if (cap <= 0) return null
    const resetAtMs = getNumber(window, 'resetAt')
    let resetText: string | null = null
    let resetAt: string | null = null
    if (resetAtMs !== null && resetAtMs > 0) {
      const resetTime = new Date(resetAtMs)
      resetAt = resetTime.toISOString()
      resetText = resetDuration(resetTime.getTime() - now.getTime())
    }
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent: clampPercent((used / cap) * 100),
      resetText,
      resetAt,
    }
  }
}
