import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const QUOTAS_ENDPOINT = 'https://api.synthetic.new/v2/quotas'

export class SyntheticProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('synthetic'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(QUOTAS_ENDPOINT, apiKey)
    const items = Array.isArray(document)
      ? document
      : isRecord(document)
        ? Object.values(document)
        : []

    const windows: UsageWindow[] = []
    for (const item of items) {
      const window = this.readQuotaWindow(item, context.now)
      if (window) windows.push(window)
    }

    if (windows.length === 0) {
      throw new HttpError('Synthetic response did not contain usable quota windows.')
    }
    return { kind: 'metric', providerId: this.id, providerName: this.name, plan: null, windows }
  }

  private readQuotaWindow(quota: unknown, now: Date): UsageWindow | null {
    if (!isRecord(quota)) return null
    const usedPercent = getNumber(quota, 'usedPercent')
    if (usedPercent === null) return null
    const label = getString(quota, 'label') ?? 'Quota'
    const windowMinutes = getNumber(quota, 'windowMinutes')
    const resetsAtRaw = getString(quota, 'resetsAt')
    let resetText: string | null = null
    let resetAt: string | null = null
    if (resetsAtRaw) {
      const parsed = new Date(resetsAtRaw)
      if (!Number.isNaN(parsed.getTime())) {
        resetAt = parsed.toISOString()
        resetText = resetDuration(parsed.getTime() - now.getTime())
      }
    } else if (windowMinutes !== null && windowMinutes > 0) {
      resetText = `${Math.round(windowMinutes)}m window`
    }
    return {
      providerId: this.id,
      providerName: this.name,
      label,
      usedPercent: clampPercent(usedPercent),
      resetText,
      resetAt,
    }
  }
}
