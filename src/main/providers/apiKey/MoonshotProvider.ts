import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { getNumber, getRecord, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const BALANCE_ENDPOINT = 'https://api.moonshot.ai/v1/users/me/balance'

export class MoonshotProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('moonshot'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('Moonshot response was not a JSON object.')
    }
    const data = getRecord(document, 'data')
    if (!data) throw new HttpError('Moonshot response did not contain data.')
    const availableBalance = getNumber(data, 'available_balance')
    if (availableBalance === null) {
      throw new HttpError('Moonshot response did not contain available_balance.')
    }
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(availableBalance),
      usdAmount: availableBalance,
    }
  }
}
