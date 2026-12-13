import { requireProviderDescriptor } from '@shared/providers'
import type { BalanceResult, MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { currency, resetDuration } from '../core/Formatting'
import {
  asNumber,
  clampPercent,
  getNumber,
  getString,
  isRecord,
  parseDateValue,
} from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const TRPC_ENDPOINT = 'https://app.kilo.ai/api/trpc'
const PROCEDURES = ['user.getCreditBlocks', 'kiloPass.getState', 'user.getAutoTopUpPaymentMethod']

const buildUsageUri = (): string => {
  const endpoint = `${TRPC_ENDPOINT}/${PROCEDURES.join(',')}`
  const input = `{${PROCEDURES.map((_, index) => `"${index}":{"json":null}`).join(',')}}`
  return `${endpoint}?batch=1&input=${encodeURIComponent(input)}`
}

const findProperty = (element: unknown, propertyName: string, maxDepth = 2): unknown => {
  if (!isRecord(element) || maxDepth < 0) return null
  if (propertyName in element) return element[propertyName]
  for (const value of Object.values(element)) {
    if (isRecord(value)) {
      const found = findProperty(value, propertyName, maxDepth - 1)
      if (found !== null && found !== undefined) return found
    }
  }
  return null
}

const findDecimal = (element: unknown, propertyNames: readonly string[]): number | null => {
  for (const propertyName of propertyNames) {
    const property = findProperty(element, propertyName)
    if (property === null || property === undefined) continue
    if (typeof property === 'object' && !Array.isArray(property)) continue
    const value = asNumber(property)
    if (value !== null) return value
  }
  return null
}

const payloadAt = (root: unknown, index: number): unknown => {
  let entry: unknown
  if (Array.isArray(root)) entry = root[index] ?? null
  else if (isRecord(root)) entry = root[String(index)] ?? null
  else return null

  if (entry === null || entry === undefined) return null
  if (isRecord(entry) && entry.error !== undefined) {
    const message = isRecord(entry.error) ? getString(entry.error, 'message') : null
    throw new HttpError(`Kilo tRPC procedure failed: ${message ?? 'unknown error'}`)
  }
  if (!isRecord(entry) || !isRecord(entry.result)) return null
  const result = entry.result
  if (result.data !== undefined) {
    const data = result.data
    if (isRecord(data) && data.json !== undefined && data.json !== null) return data.json
    return data ?? null
  }
  if (result.json !== undefined && result.json !== null) return result.json
  return null
}

interface KiloCredits {
  used: number
  total: number
  remaining: number
}

interface KiloPass {
  used: number
  total: number
  resetsAt: Date | null
}

const parseCredits = (payload: unknown): KiloCredits | null => {
  if (payload === null || payload === undefined) return null
  const creditBlocks = findProperty(payload, 'creditBlocks')
  if (Array.isArray(creditBlocks) && creditBlocks.length > 0) {
    let total = 0
    let remaining = 0
    let sawTotal = false
    let sawRemaining = false
    for (const block of creditBlocks) {
      if (!isRecord(block)) continue
      const amount = getNumber(block, 'amount_mUsd')
      if (amount !== null) {
        total += amount / 1_000_000
        sawTotal = true
      }
      const balance = getNumber(block, 'balance_mUsd')
      if (balance !== null) {
        remaining += balance / 1_000_000
        sawRemaining = true
      }
    }
    if (sawTotal || sawRemaining) {
      return {
        used: sawTotal && sawRemaining ? Math.max(0, total - remaining) : 0,
        total: Math.max(0, total),
        remaining: Math.max(0, remaining),
      }
    }
  }

  const totalBalance = findProperty(payload, 'totalBalance_mUsd')
  if (totalBalance !== null && totalBalance !== undefined) {
    const balance = asNumber(totalBalance)
    if (balance !== null) {
      const value = Math.max(0, balance / 1_000_000)
      return { used: 0, total: value, remaining: value }
    }
  }

  const used = findDecimal(payload, ['used', 'usedCredits', 'creditsUsed', 'consumed', 'spent'])
  const totalGeneric = findDecimal(payload, ['total', 'totalCredits', 'creditsTotal', 'limit'])
  const remainingGeneric = findDecimal(payload, [
    'remaining',
    'remainingCredits',
    'creditsRemaining',
  ])
  if (used === null && totalGeneric === null && remainingGeneric === null) return null
  const resolvedTotal = totalGeneric ?? Math.max(0, (used ?? 0) + (remainingGeneric ?? 0))
  const resolvedRemaining = remainingGeneric ?? Math.max(0, resolvedTotal - (used ?? 0))
  return {
    used: Math.max(0, used ?? resolvedTotal - resolvedRemaining),
    total: Math.max(0, resolvedTotal),
    remaining: Math.max(0, resolvedRemaining),
  }
}

const parsePass = (payload: unknown): KiloPass | null => {
  if (payload === null || payload === undefined) return null
  const subscription = findProperty(payload, 'subscription')
  const source = isRecord(subscription) ? subscription : isRecord(payload) ? payload : null
  if (!source) return null
  const used = getNumber(source, 'currentPeriodUsageUsd')
  const baseCredits = getNumber(source, 'currentPeriodBaseCreditsUsd')
  if (used === null || baseCredits === null) return null
  const bonusCredits = getNumber(source, 'currentPeriodBonusCreditsUsd') ?? 0
  const total = Math.max(0, baseCredits) + Math.max(0, bonusCredits)
  const resetsAtRaw = getString(source, 'nextBillingAt', 'nextRenewalAt', 'renewsAt', 'renewAt')
  return {
    used: Math.max(0, used),
    total,
    resetsAt: parseDateValue(resetsAtRaw),
  }
}

const parsePlanName = (payload: unknown): string | null => {
  if (payload === null || payload === undefined) return null
  const subscriptionProperty = findProperty(payload, 'subscription')
  if (subscriptionProperty === null) return null
  const hasSubscription = subscriptionProperty !== undefined
  const source = isRecord(subscriptionProperty)
    ? subscriptionProperty
    : isRecord(payload)
      ? payload
      : null
  if (!source) return null
  const tier = getString(source, 'tier', 'planName', 'tierName', 'passName', 'subscriptionName')
  if (tier && tier.trim() !== '') {
    const labels: Record<string, string> = {
      tier_19: 'Starter',
      tier_49: 'Pro',
      tier_199: 'Expert',
    }
    return labels[tier.trim()] ?? tier.trim()
  }
  const hasPassShape =
    getNumber(source, 'currentPeriodUsageUsd') !== null ||
    getNumber(source, 'currentPeriodBaseCreditsUsd') !== null ||
    getNumber(source, 'currentPeriodBonusCreditsUsd') !== null
  return hasSubscription || hasPassShape ? 'Kilo Pass' : null
}

export class KiloProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('kilo'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | BalanceResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(buildUsageUri(), apiKey)
    const creditPayload = payloadAt(document, 0)
    const passPayload = payloadAt(document, 1)
    const pass = parsePass(passPayload)
    const credits = parseCredits(creditPayload)
    const planName = parsePlanName(passPayload)

    if (pass) {
      const usedPercent = pass.total > 0 ? (pass.used / pass.total) * 100 : 100
      const planParts: string[] = []
      if (planName) planParts.push(planName)
      if (credits) planParts.push(`Balance ${currency(credits.remaining)}`)
      const window: UsageWindow = {
        providerId: this.id,
        providerName: this.name,
        label: 'Pass',
        usedPercent: clampPercent(usedPercent),
        resetText:
          pass.resetsAt !== null
            ? resetDuration(pass.resetsAt.getTime() - context.now.getTime())
            : null,
        resetAt: pass.resetsAt ? pass.resetsAt.toISOString() : null,
      }
      return {
        kind: 'metric',
        providerId: this.id,
        providerName: this.name,
        plan: planParts.length > 0 ? planParts.join(' - ') : null,
        windows: [window],
      }
    }

    if (!credits) {
      throw new HttpError('Kilo response did not contain credit or pass usage.')
    }
    return {
      kind: 'balance',
      providerId: this.id,
      providerName: this.name,
      balanceText: currency(credits.remaining),
      usdAmount: credits.remaining,
    }
  }
}
