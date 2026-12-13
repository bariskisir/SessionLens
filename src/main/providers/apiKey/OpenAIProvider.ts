import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { getNumber, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const CREDIT_GRANTS_ENDPOINT = 'https://api.openai.com/v1/dashboard/billing/credit_grants'

export class OpenAIProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('openai'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(CREDIT_GRANTS_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('OpenAI response was not a JSON object.')
    }
    const totalAvailable = getNumber(document, 'total_available')
    if (totalAvailable === null) {
      throw new HttpError('OpenAI response did not contain total_available.')
    }
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(totalAvailable),
      usdAmount: totalAvailable,
    }
  }
}
