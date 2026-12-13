import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult, MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithHeaders, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import { clampPercent, getArray, getNumber, getRecord, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const INTERNATIONAL_ENDPOINT = 'https://api.minimax.io/v1/token_plan/remains'
const CHINA_ENDPOINT = 'https://api.minimaxi.com/v1/token_plan/remains'

const minimaxHeaders = (apiKey: string): Record<string, string> => ({
  Authorization: `Bearer ${apiKey}`,
  'MM-API-Source': 'SessionLens',
})

export class MiniMaxProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('minimax'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    let document: unknown
    try {
      document = await getJsonWithHeaders(INTERNATIONAL_ENDPOINT, minimaxHeaders(apiKey))
    } catch {
      document = await getJsonWithHeaders(CHINA_ENDPOINT, minimaxHeaders(apiKey))
    }
    if (!isRecord(document)) {
      throw new HttpError('MiniMax response was not a JSON object.')
    }

    const dataRecord = getRecord(document, 'data') ?? document
    const pointsBalance = getNumber(dataRecord, 'points_balance')
    const pointsText = pointsBalance !== null ? `${pointsBalance.toFixed(2)} pts` : null
    const windows: UsageWindow[] = []
    const modelRemains = getArray(dataRecord, 'model_remains') ?? []

    for (const model of modelRemains) {
      if (!isRecord(model)) continue
      const modelName = getString(model, 'model_name', 'model', 'name') ?? 'Model'
      const remainingPercent = getNumber(model, 'current_interval_remaining_percent')
      let usedPercent: number | null = null
      if (remainingPercent !== null) {
        usedPercent = 100 - remainingPercent
      } else {
        const usageCount = getNumber(model, 'current_interval_usage_count')
        const totalCount = getNumber(model, 'current_interval_total_count')
        if (usageCount !== null && totalCount !== null && totalCount > 0) {
          usedPercent = (usageCount / totalCount) * 100
        }
      }
      if (usedPercent === null) continue
      const endTime = getString(model, 'end_time')
      let resetText: string | null = null
      let resetAt: string | null = null
      if (endTime) {
        const parsed = new Date(endTime)
        if (!Number.isNaN(parsed.getTime())) {
          resetAt = parsed.toISOString()
          resetText = resetDuration(parsed.getTime() - context.now.getTime())
        }
      }
      windows.push({
        providerId: this.id,
        providerName: this.name,
        label: modelName,
        usedPercent: clampPercent(usedPercent),
        resetText,
        resetAt,
      })
    }

    if (windows.length === 0 && pointsText !== null) {
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: pointsText,
      }
    }
    if (windows.length === 0) {
      throw new HttpError('MiniMax response did not contain usable model usage windows.')
    }
    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan: pointsText,
      windows,
    }
  }
}
