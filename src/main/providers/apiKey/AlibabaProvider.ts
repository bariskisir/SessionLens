import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { HttpError, postJsonWithHeaders } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import { clampPercent, getArray, getNumber, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const ENDPOINT =
  'https://modelstudio.console.alibabacloud.com/data/api.json?action=zeldaEasy.broadscope-bailian.codingPlan.queryCodingPlanInstanceInfoV2&product=broadscope-bailian&api=queryCodingPlanInstanceInfoV2&currentRegionId=ap-southeast-1'

const alibabaHeaders = (apiKey: string): Record<string, string> => ({
  Authorization: `Bearer ${apiKey}`,
  'x-api-key': apiKey,
  'X-DashScope-API-Key': apiKey,
  Accept: 'application/json',
})

export class AlibabaProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('alibaba'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await postJsonWithHeaders(ENDPOINT, {}, alibabaHeaders(apiKey))
    if (!isRecord(document)) {
      throw new HttpError('Alibaba response was not a JSON object.')
    }

    const quotas = getArray(document, 'codingPlanQuotaWindows', 'quotaWindows', 'data') ?? []
    const windows: UsageWindow[] = []
    for (const quota of quotas) {
      if (!isRecord(quota)) continue
      const usedPercent = getNumber(quota, 'usedAmount', 'usagePercent')
      if (usedPercent === null) continue
      const label = getString(quota, 'windowType') ?? 'Quota'
      const resetRaw = getString(quota, 'nextResetAt')
      let resetText: string | null = null
      let resetAt: string | null = null
      if (resetRaw) {
        const parsed = new Date(resetRaw)
        if (!Number.isNaN(parsed.getTime())) {
          resetAt = parsed.toISOString()
          resetText = resetDuration(parsed.getTime() - context.now.getTime())
        }
      }
      windows.push({
        providerId: this.id,
        providerName: this.name,
        label,
        usedPercent: clampPercent(usedPercent),
        resetText,
        resetAt,
      })
    }

    if (windows.length === 0) {
      throw new HttpError('Alibaba response did not contain usable quota windows.')
    }
    return { kind: 'metric', providerId: this.id, providerName: this.name, plan: null, windows }
  }
}
