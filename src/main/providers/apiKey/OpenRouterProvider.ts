import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { getNumber, getRecord, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const CREDITS_ENDPOINT = 'https://openrouter.ai/api/v1/credits'

export class OpenRouterProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('openrouter'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(CREDITS_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('OpenRouter response was not a JSON object.')
    }
    const data = getRecord(document, 'data')
    if (!data) throw new HttpError('OpenRouter response did not contain data.')
    const totalCredits = getNumber(data, 'total_credits')
    const totalUsage = getNumber(data, 'total_usage')
    if (totalCredits === null || totalUsage === null) {
      throw new HttpError('OpenRouter response did not contain total_credits and total_usage.')
    }
    const remaining = totalCredits - totalUsage
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(remaining),
      usdAmount: remaining,
    }
  }
}
