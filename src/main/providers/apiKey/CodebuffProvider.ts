import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { HttpError, postJsonWithHeaders } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const USAGE_ENDPOINT = 'https://www.codebuff.com/api/v1/usage'

export class CodebuffProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('codebuff'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await postJsonWithHeaders(
      USAGE_ENDPOINT,
      { fingerprintId: 'sessionlens-usage' },
      { Authorization: `Bearer ${apiKey}` },
    )
    if (!isRecord(document)) {
      throw new HttpError('Codebuff response was not a JSON object.')
    }
    const usage = getNumber(document, 'usage')
    const quota = getNumber(document, 'quota')
    if (usage === null || quota === null || quota <= 0) {
      throw new HttpError('Codebuff response did not contain usable usage and quota.')
    }
    const nextReset = getString(document, 'next_quota_reset')
    let resetText: string | null = null
    let resetAt: string | null = null
    if (nextReset) {
      const parsed = new Date(nextReset)
      if (!Number.isNaN(parsed.getTime())) {
        resetAt = parsed.toISOString()
        resetText = resetDuration(parsed.getTime() - context.now.getTime())
      }
    }
    const remainingBalance = getNumber(document, 'remainingBalance')
    const plan = remainingBalance !== null ? `Balance ${remainingBalance.toFixed(2)}` : null
    const window: UsageWindow = {
      providerId: this.id,
      providerName: this.name,
      label: 'Quota',
      usedPercent: clampPercent((usage / quota) * 100),
      resetText,
      resetAt,
    }
    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan,
      windows: [window],
    }
  }
}
