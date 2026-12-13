import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { getNumber, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const BALANCE_ENDPOINT = 'https://api.poe.com/usage/current_balance'

export class PoeProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('poe'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('Poe response was not a JSON object.')
    }
    const balance = getNumber(document, 'current_point_balance')
    if (balance === null) {
      throw new HttpError('Poe response did not contain current_point_balance.')
    }
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: `${balance.toFixed(2)} pts`,
    }
  }
}
