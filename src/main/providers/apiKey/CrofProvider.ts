import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult, MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency, resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const USAGE_ENDPOINT = 'https://crof.ai/usage_api/'
const RESET_TIME_ZONE = 'America/Chicago'

const chicagoOffsetMs = (date: Date): number => {
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: RESET_TIME_ZONE,
    timeZoneName: 'shortOffset',
  })
    .formatToParts(date)
    .find((part) => part.type === 'timeZoneName')?.value
  const match = /^GMT([+-])(\d+)$/.exec(label ?? '')
  if (!match) return 0
  const sign = match[1] === '-' ? -1 : 1
  return sign * Number(match[2]) * 3_600_000
}

const nextRequestReset = (now: Date): Date => {
  const wall = new Date(now.getTime() + chicagoOffsetMs(now))
  const nextUtcMidnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1)
  return new Date(nextUtcMidnight - chicagoOffsetMs(new Date(nextUtcMidnight)))
}

export class CrofProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('crof'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(USAGE_ENDPOINT, apiKey)
    if (!isRecord(document)) {
      throw new HttpError('Crof response was not a JSON object.')
    }
    const credits = getNumber(document, 'credits')
    if (credits === null) {
      throw new HttpError('Crof response did not contain credits.')
    }

    const requestsPlan = getNumber(document, 'requestsPlan', 'requests_plan')
    const usableRequests = getNumber(document, 'usableRequests', 'usable_requests')

    if (requestsPlan !== null && usableRequests !== null) {
      const clampedUsable = Math.max(0, Math.min(requestsPlan, usableRequests))
      const usedPercent =
        requestsPlan > 0 ? 100 - Math.floor((clampedUsable / requestsPlan) * 100) : 100
      const resetTime = nextRequestReset(context.now)
      const windows: UsageWindow[] = [
        {
          providerId: this.id,
          providerName: this.name,
          label: 'Requests',
          usedPercent: clampPercent(usedPercent),
          resetText: resetDuration(resetTime.getTime() - context.now.getTime()),
          resetAt: resetTime.toISOString(),
        },
        {
          providerId: this.id,
          providerName: this.name,
          label: 'Credits',
          usedPercent: credits > 0 ? 0 : 100,
        },
      ]
      return { kind: 'metric', providerId: this.id, providerName: this.name, plan: null, windows }
    }

    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(credits),
      usdAmount: credits,
    }
  }
}
