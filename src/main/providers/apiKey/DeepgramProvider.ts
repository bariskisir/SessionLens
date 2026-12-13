import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult } from '@shared/types'
import { getJsonWithHeaders, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency } from '../core/Formatting'
import { getArray, getNumber, getString } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const PROJECTS_ENDPOINT = 'https://api.deepgram.com/v1/projects'

const deepgramHeaders = (apiKey: string): Record<string, string> => ({
  Authorization: `Token ${apiKey}`,
  Accept: 'application/json',
})

const enumerateItems = (root: unknown, propertyName: string): unknown[] =>
  Array.isArray(root) ? root : (getArray(root, propertyName) ?? [])

export class DeepgramProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('deepgram'))
  }

  public async query(context: ProviderQueryContext): Promise<BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const projectsDocument = await getJsonWithHeaders(PROJECTS_ENDPOINT, deepgramHeaders(apiKey))
    let projectId: string | null = null
    for (const project of enumerateItems(projectsDocument, 'projects')) {
      const candidate = getString(project, 'project_id', 'projectId', 'id')
      if (candidate && candidate.trim() !== '') {
        projectId = candidate
        break
      }
    }
    if (!projectId) {
      throw new HttpError('Deepgram response did not contain a project_id.')
    }

    const balancesDocument = await getJsonWithHeaders(
      `https://api.deepgram.com/v1/projects/${encodeURIComponent(projectId)}/balances`,
      deepgramHeaders(apiKey),
    )
    let total = 0
    let found = false
    for (const balance of enumerateItems(balancesDocument, 'balances')) {
      const amount = getNumber(balance, 'amount', 'balance', 'total_balance')
      if (amount === null) continue
      const units = getString(balance, 'units', 'currency')
      if (units && units.trim() !== '' && units.toLowerCase() !== 'usd') continue
      total += amount
      found = true
    }
    if (!found) {
      throw new HttpError('Deepgram response did not contain a balance amount.')
    }
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(total),
      usdAmount: total,
    }
  }
}
