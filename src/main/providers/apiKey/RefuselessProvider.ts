import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currencyForUnit } from '../core/Formatting'
import { getNumber, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const BALANCE_ENDPOINT = 'https://api.refuseless.com/v1/credits'

export class RefuselessProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('refuseless'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('Refuseless response was not a JSON object.')
    }
    const balance = getNumber(document, 'balance')
    if (balance === null) {
      throw new HttpError('Refuseless response did not contain balance.')
    }
    const unit = getString(document, 'unit')
    const normalizedUnit = unit?.trim().toLowerCase() ?? null
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currencyForUnit(balance, unit),
      usdAmount: normalizedUnit === null || normalizedUnit === 'usd' ? balance : null,
      cnyAmount: normalizedUnit === 'cny' ? balance : null,
    }
  }
}
