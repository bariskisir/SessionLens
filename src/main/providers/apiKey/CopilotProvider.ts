import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithHeaders, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { capitalize, resetDuration } from '../core/Formatting'
import { clampPercent, getBoolean, getNumber, getRecord, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const COPILOT_ENDPOINT = 'https://api.github.com/copilot_internal/user'

interface QuotaSnapshot {
  percentRemaining: number | null
  hasPercentRemaining: boolean
  unlimited: boolean
}

const readSnapshot = (value: unknown): QuotaSnapshot | null => {
  if (!isRecord(value)) return null
  const percentRemaining = getNumber(value, 'percent_remaining')
  return {
    percentRemaining,
    hasPercentRemaining: getBoolean(value, 'has_percent_remaining') || percentRemaining !== null,
    unlimited: getBoolean(value, 'unlimited'),
  }
}

const snapshotFromCounters = (
  monthly: number | null,
  limited: number | null,
): QuotaSnapshot | null => {
  if (monthly === null || limited === null || monthly <= 0) return null
  const percentRemaining = clampPercent((Math.max(0, limited) / monthly) * 100)
  return { percentRemaining, hasPercentRemaining: true, unlimited: false }
}

const resolveSnapshots = (
  root: Record<string, unknown>,
): { premium: QuotaSnapshot | null; chat: QuotaSnapshot | null } => {
  const monthlyQuotas = getRecord(root, 'monthly_quotas')
  const limitedQuotas = getRecord(root, 'limited_user_quotas')
  const monthlyPremium = monthlyQuotas ? getNumber(monthlyQuotas, 'completions') : null
  const limitedPremium = limitedQuotas ? getNumber(limitedQuotas, 'completions') : null
  const monthlyChat = monthlyQuotas ? getNumber(monthlyQuotas, 'chat') : null
  const limitedChat = limitedQuotas ? getNumber(limitedQuotas, 'chat') : null

  let directPremium: QuotaSnapshot | null = null
  let directChat: QuotaSnapshot | null = null
  const snapshots = getRecord(root, 'quota_snapshots')
  if (snapshots) {
    directPremium = readSnapshot(snapshots.premium_interactions)
    directChat = readSnapshot(snapshots.chat)
    if (!directPremium || !directChat) {
      let firstUsable: QuotaSnapshot | null = null
      for (const [key, value] of Object.entries(snapshots)) {
        if (key === 'premium_interactions' || key === 'chat') continue
        const snapshot = readSnapshot(value)
        if (!snapshot) continue
        if (firstUsable === null) firstUsable = snapshot
        const name = key.toLowerCase()
        if (!directChat && name.includes('chat')) {
          directChat = snapshot
          continue
        }
        if (
          !directPremium &&
          (name.includes('premium') || name.includes('completion') || name.includes('code'))
        ) {
          directPremium = snapshot
        }
      }
      if (!directPremium && !directChat) directChat = firstUsable
    }
  }

  const usable = (snapshot: QuotaSnapshot | null): QuotaSnapshot | null =>
    snapshot?.hasPercentRemaining && !snapshot.unlimited ? snapshot : null

  const fallbackPremium = snapshotFromCounters(monthlyPremium, limitedPremium)
  const fallbackChat = snapshotFromCounters(monthlyChat, limitedChat)

  const prefer = (
    direct: QuotaSnapshot | null,
    fallback: QuotaSnapshot | null,
  ): QuotaSnapshot | null => {
    if (direct?.unlimited) return usable(fallback)
    return usable(direct) ?? usable(fallback)
  }

  return {
    premium: prefer(directPremium, fallbackPremium),
    chat: prefer(directChat, fallbackChat),
  }
}

export class CopilotProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('copilot'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithHeaders(COPILOT_ENDPOINT, {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    })
    if (!isRecord(document)) {
      throw new HttpError('Copilot response was not a JSON object.')
    }

    const resetRaw = getString(document, 'quota_reset_date')
    let resetsAt: Date | null = null
    if (resetRaw && resetRaw.trim() !== '') {
      const parsed = new Date(resetRaw)
      if (!Number.isNaN(parsed.getTime())) resetsAt = parsed
    }

    const { premium, chat } = resolveSnapshots(document)
    const windows: UsageWindow[] = []
    const premiumWindow = this.windowFromSnapshot('Premium', premium, context.now, resetsAt)
    const chatWindow = this.windowFromSnapshot('Chat', chat, context.now, resetsAt)
    if (premiumWindow) windows.push(premiumWindow)
    if (chatWindow) windows.push(chatWindow)

    const plan = capitalize(getString(document, 'copilot_plan', 'copilot_plan_type') ?? '')

    if (windows.length === 0) {
      const tokenBasedBilling = getBoolean(document, 'token_based_billing')
      const hasUnlimitedQuota = premium?.unlimited === true || chat?.unlimited === true
      if (tokenBasedBilling || hasUnlimitedQuota) {
        return {
          kind: 'metric',
          providerId: this.id,
          providerName: this.name,
          plan: plan || null,
          windows: [],
        }
      }
      throw new HttpError('Copilot response did not contain usable quota windows.')
    }

    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan: plan || null,
      windows,
    }
  }

  private windowFromSnapshot(
    label: string,
    snapshot: QuotaSnapshot | null,
    now: Date,
    resetsAt: Date | null,
  ): UsageWindow | null {
    if (
      !snapshot?.hasPercentRemaining ||
      snapshot.unlimited ||
      snapshot.percentRemaining === null
    ) {
      return null
    }
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent: clampPercent(100 - snapshot.percentRemaining),
      resetText: resetsAt !== null ? resetDuration(resetsAt.getTime() - now.getTime()) : null,
      resetAt: resetsAt ? resetsAt.toISOString() : null,
    }
  }
}
