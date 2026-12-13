import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { clampPercent, getNumber, getRecord, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const BALANCE_ENDPOINT = 'https://api.venice.ai/api/v1/billing/balance'

export class VeniceProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('venice'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(BALANCE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('Venice response was not a JSON object.')
    }
    const canConsume = document.canConsume === true
    const currencyName = getString(document, 'consumptionCurrency')?.toUpperCase() ?? null
    const balances = getRecord(document, 'balances')
    const usd = balances ? getNumber(balances, 'usd') : getNumber(document, 'usd')
    const diem = balances ? getNumber(balances, 'diem') : getNumber(document, 'diem')
    const allocation = getNumber(document, 'diemEpochAllocation')

    if (!canConsume) {
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: 'Unavailable',
      }
    }
    if (currencyName === 'USD' && usd !== null && usd > 0) {
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: currency(usd),
        usdAmount: usd,
      }
    }
    if (currencyName !== 'USD' && diem !== null && allocation !== null && allocation > 0) {
      const usedPercent = clampPercent(((allocation - diem) / allocation) * 100)
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: `DIEM ${diem.toFixed(2)} / ${allocation.toFixed(2)} (${usedPercent.toFixed(1)}%)`,
      }
    }
    if (diem !== null && diem > 0) {
      if (allocation !== null && allocation > 0) {
        const usedPercent = clampPercent(((allocation - diem) / allocation) * 100)
        return {
          kind: 'balance',
          providerId: this.id,
          providerName: this.name,
          balanceText: `DIEM ${diem.toFixed(2)} / ${allocation.toFixed(2)} (${usedPercent.toFixed(1)}%)`,
        }
      }
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: `DIEM ${diem.toFixed(2)}`,
      }
    }
    if (usd !== null && usd > 0) {
      return {
        kind: 'balance',
        providerId: this.id,
        providerName: this.name,
        balanceText: currency(usd),
        usdAmount: usd,
      }
    }
    throw new HttpError('Venice response did not contain a usable balance.')
  }
}
