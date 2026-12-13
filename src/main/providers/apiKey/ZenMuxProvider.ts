import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult, MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { capitalize, currency, resetDuration } from '../core/Formatting'
import { getNumber, getRecord, getString, isRecord, normalizeFractionOrPercent } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const MANAGEMENT_BASE = 'https://zenmux.ai/api/v1/management'
const SUBSCRIPTION_ENDPOINT = `${MANAGEMENT_BASE}/subscription/detail`
const BALANCE_ENDPOINT = `${MANAGEMENT_BASE}/payg/balance`

export class ZenMuxProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('zenmux'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    let subscriptionError: unknown = null
    try {
      const document = await getJsonWithBearer(SUBSCRIPTION_ENDPOINT, apiKey)
      if (!isRecord(document)) {
        throw new HttpError('ZenMux subscription response was not a JSON object.')
      }
      if (document.success === false) {
        throw new HttpError('ZenMux subscription response reported failure.')
      }
      const data = getRecord(document, 'data')
      if (!data) throw new HttpError('ZenMux subscription response did not contain data.')
      const plan = getRecord(data, 'plan')
      const tier = plan ? getString(plan, 'tier') : null

      const windows: UsageWindow[] = []
      const fiveHour = this.quotaWindow(getRecord(data, 'quota_5_hour'), '5h', context.now)
      const weekly = this.quotaWindow(getRecord(data, 'quota_7_day'), '7d', context.now)
      if (fiveHour) windows.push(fiveHour)
      if (weekly) windows.push(weekly)
      if (windows.length === 0) {
        throw new HttpError('ZenMux subscription response did not contain usable quota windows.')
      }

      let planText = tier && tier.trim() !== '' ? `${capitalize(tier.trim())} plan` : null
      try {
        const balanceDocument = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
        const balanceData = isRecord(balanceDocument) ? getRecord(balanceDocument, 'data') : null
        const totalCredits = balanceData ? getNumber(balanceData, 'total_credits') : null
        if (totalCredits !== null) {
          const balanceText = `PAYG ${currency(totalCredits)}`
          planText = planText ? `${planText} Â· ${balanceText}` : balanceText
        }
      } catch {
        planText = planText ?? null
      }

      return {
        kind: 'metric',
        providerId: this.id,
        providerName: this.name,
        plan: planText,
        windows,
      }
    } catch (error) {
      subscriptionError = error
    }

    try {
      const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
      if (!isRecord(document)) {
        throw new HttpError('ZenMux balance response was not a JSON object.')
      }
      const data = getRecord(document, 'data')
      if (!data) throw new HttpError('ZenMux balance response did not contain data.')
      const totalCredits = getNumber(data, 'total_credits')
      if (totalCredits === null) {
        throw new HttpError('ZenMux balance response did not contain data.total_credits.')
      }
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: currency(totalCredits),
        usdAmount: totalCredits,
      }
    } catch {
      throw subscriptionError instanceof Error
        ? subscriptionError
        : new HttpError('ZenMux subscription and balance queries failed.')
    }
  }

  private quotaWindow(
    quota: Record<string, unknown> | null,
    label: string,
    now: Date,
  ): UsageWindow | null {
    if (!quota) return null
    const usedPercent = normalizeFractionOrPercent(getNumber(quota, 'usage_percentage'))
    if (usedPercent === null) return null
    const resetsAtRaw = getString(quota, 'resets_at')
    let resetText: string | null = null
    let resetAt: string | null = null
    if (resetsAtRaw) {
      const parsed = new Date(resetsAtRaw)
      if (!Number.isNaN(parsed.getTime())) {
        resetAt = parsed.toISOString()
        resetText = resetDuration(parsed.getTime() - now.getTime())
      }
    }
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent,
      resetText,
      resetAt,
    }
  }
}
