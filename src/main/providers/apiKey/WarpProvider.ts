import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { HttpError, postJsonWithHeaders } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import {
  asNumber,
  clampPercent,
  getNumber,
  getPath,
  getRecord,
  getString,
  isRecord,
} from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const GRAPHQL_ENDPOINT = 'https://app.warp.dev/graphql/v2?op=GetRequestLimitInfo'

const QUERY = {
  query:
    'query GetRequestLimitInfo($requestContext: RequestContext!) { user(requestContext: $requestContext) { __typename ... on UserOutput { user { requestLimitInfo { isUnlimited nextRefreshTime requestLimit requestsUsedSinceLastRefresh } bonusGrants { requestCreditsGranted requestCreditsRemaining expiration } workspaces { bonusGrantsInfo { grants { requestCreditsGranted requestCreditsRemaining expiration } } } } } } }',
  variables: {
    requestContext: {
      clientContext: {},
      osContext: { category: 'macOS', name: 'macOS', version: '15.0' },
    },
  },
  operationName: 'GetRequestLimitInfo',
}

const parseBonusPlan = (user: Record<string, unknown>): string | null => {
  let totalGranted = 0
  let totalRemaining = 0

  const accumulate = (grants: unknown): void => {
    if (!Array.isArray(grants)) return
    for (const grant of grants) {
      if (!isRecord(grant)) continue
      totalGranted += asNumber(grant.requestCreditsGranted) ?? 0
      totalRemaining += asNumber(grant.requestCreditsRemaining) ?? 0
    }
  }

  accumulate(user.bonusGrants)
  if (Array.isArray(user.workspaces)) {
    for (const workspace of user.workspaces) {
      if (!isRecord(workspace)) continue
      const grantsInfo = getRecord(workspace, 'bonusGrantsInfo')
      if (grantsInfo) accumulate(grantsInfo.grants)
    }
  }

  return totalGranted > 0
    ? `+${Math.round(totalRemaining)}/${Math.round(totalGranted)} bonus`
    : null
}

export class WarpProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('warp'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await postJsonWithHeaders(GRAPHQL_ENDPOINT, QUERY, {
      Authorization: `Bearer ${apiKey}`,
      'x-warp-client-id': 'warp-app',
      'x-warp-os-category': 'macOS',
      'x-warp-os-name': 'macOS',
      'User-Agent': 'Warp/1.0',
    })
    if (!isRecord(document)) {
      throw new HttpError('Warp response was not a JSON object.')
    }
    if (Array.isArray(document.errors) && document.errors.length > 0) {
      throw new HttpError('Warp GraphQL errors returned.')
    }

    const user = getPath(document, ['data', 'user', 'user'])
    if (!isRecord(user)) {
      throw new HttpError('Warp response did not contain requestLimitInfo.')
    }
    const info = getRecord(user, 'requestLimitInfo') ?? user
    const bonusPlan = parseBonusPlan(user)

    const isUnlimited =
      typeof info.isUnlimited === 'string'
        ? ['true', '1'].includes(info.isUnlimited.toLowerCase())
        : info.isUnlimited === true

    if (isUnlimited) {
      const window: UsageWindow = {
        providerId: this.id,
        providerName: this.name,
        label: 'Requests',
        usedPercent: 0,
        resetText: null,
      }
      return {
        kind: 'metric',
        providerId: this.id,
        providerName: this.name,
        plan: bonusPlan ?? 'Unlimited',
        windows: [window],
      }
    }

    const requestLimit = getNumber(info, 'requestLimit')
    const requestsUsed = getNumber(info, 'requestsUsedSinceLastRefresh')
    if (requestLimit === null || requestsUsed === null || requestLimit <= 0) {
      throw new HttpError('Warp response did not contain valid request limit info.')
    }

    const nextRefresh = getString(info, 'nextRefreshTime')
    let resetText: string | null = null
    let resetAt: string | null = null
    if (nextRefresh) {
      const parsed = new Date(nextRefresh)
      if (!Number.isNaN(parsed.getTime())) {
        resetAt = parsed.toISOString()
        resetText = resetDuration(parsed.getTime() - context.now.getTime())
      }
    }

    const window: UsageWindow = {
      providerId: this.id,
      providerName: this.name,
      label: 'Requests',
      usedPercent: clampPercent((requestsUsed / requestLimit) * 100),
      resetText,
      resetAt,
    }
    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan: bonusPlan,
      windows: [window],
    }
  }
}
