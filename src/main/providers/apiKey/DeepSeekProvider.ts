import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { getArray, getNumber, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const BALANCE_ENDPOINT = 'https://api.deepseek.com/user/balance'

export class DeepSeekProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('deepseek'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('DeepSeek response was not a JSON object.')
    }
    const balanceInfos = getArray(document, 'balance_infos')
    if (!balanceInfos) {
      throw new HttpError('DeepSeek response did not contain balance_infos.')
    }

    let usd: number | null = null
    let cny: number | null = null
    for (const balanceInfo of balanceInfos) {
      const amount = getNumber(balanceInfo, 'total_balance')
      if (amount === null) continue
      const unit = getString(balanceInfo, 'currency')?.toLowerCase()
      if (unit === 'usd') usd = amount
      else if (unit === 'cny') cny = amount
    }

    const parts: string[] = []
    if (usd !== null) parts.push(currency(usd))
    if (cny !== null && cny !== 0) parts.push(currency(cny, '\u00A5'))
    if (parts.length === 0) {
      throw new HttpError('DeepSeek response did not contain a USD or CNY balance.')
    }

    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: parts.join(' / '),
      usdAmount: usd,
      cnyAmount: cny,
    }
  }
}
