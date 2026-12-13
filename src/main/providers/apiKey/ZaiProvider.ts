import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithBearer, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, getRecord, getString, isRecord } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const QUOTA_ENDPOINT = 'https://api.z.ai/api/monitor/usage/quota/limit'

const UNIT_MINUTES: Record<number, number> = {
  1: 24 * 60,
  3: 60,
  5: 1,
  6: 7 * 24 * 60,
}

const UNIT_LABELS: Record<number, string> = {
  1: 'day',
  3: 'hour',
  5: 'minute',
  6: 'week',
}

interface ZaiLimitEntry {
  type: 'TOKENS_LIMIT' | 'TIME_LIMIT'
  unit: number
  number: number
  usage: number | null
  currentValue: number | null
  remaining: number | null
  percentage: number | null
  nextResetTime: number | null
}

const readLimitEntry = (record: Record<string, unknown>): ZaiLimitEntry | null => {
  const type = getString(record, 'type')
  if (type !== 'TOKENS_LIMIT' && type !== 'TIME_LIMIT') return null
  const unitRaw = getNumber(record, 'unit')
  const unit = unitRaw !== null && unitRaw in UNIT_MINUTES ? Math.trunc(unitRaw) : 0
  return {
    type,
    unit,
    number: getNumber(record, 'number') ?? 0,
    usage: getNumber(record, 'usage'),
    currentValue: getNumber(record, 'currentValue'),
    remaining: getNumber(record, 'remaining'),
    percentage: getNumber(record, 'percentage'),
    nextResetTime: getNumber(record, 'nextResetTime'),
  }
}

const usedPercentOf = (entry: ZaiLimitEntry): number | null => {
  if (entry.usage !== null && entry.usage > 0) {
    let used: number | null = null
    if (entry.remaining !== null) {
      const usedFromRemaining = entry.usage - entry.remaining
      used =
        entry.currentValue !== null
          ? Math.max(usedFromRemaining, entry.currentValue)
          : usedFromRemaining
    } else if (entry.currentValue !== null) {
      used = entry.currentValue
    }
    if (used !== null) {
      return clampPercent((Math.max(0, Math.min(entry.usage, used)) / entry.usage) * 100)
    }
  }
  return entry.percentage === null ? null : clampPercent(entry.percentage)
}

const windowMinutesOf = (entry: ZaiLimitEntry): number | null => {
  if (entry.number <= 0) return null
  const unitMinutes = UNIT_MINUTES[entry.unit]
  return unitMinutes !== undefined ? entry.number * unitMinutes : null
}

const labelOf = (entry: ZaiLimitEntry): string => {
  if (entry.type === 'TIME_LIMIT') return 'MCP'
  const unitLabel = UNIT_LABELS[entry.unit]
  if (entry.number === 5 && unitLabel === 'hour') return '5-hour'
  if (unitLabel && entry.number > 0) {
    const suffix = entry.number === 1 ? unitLabel : `${unitLabel}s`
    return `${entry.number} ${suffix} window`
  }
  return 'Tokens'
}

export class ZaiProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('zai'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithBearer(QUOTA_ENDPOINT, apiKey)
    if (!isRecord(document) && !Array.isArray(document)) {
      throw new HttpError('Zai response was not a JSON document.')
    }

    let limits: unknown[] = []
    let plan: string | null = null
    if (Array.isArray(document)) {
      limits = document
    } else {
      if (document.success === false) {
        throw new HttpError(getString(document, 'msg') ?? 'Zai API reported failure.')
      }
      const data = getRecord(document, 'data') ?? document
      if (Array.isArray(data.limits)) limits = data.limits
      const rawPlan = getString(data, 'planName', 'plan', 'plan_type', 'packageName', 'level')
      if (rawPlan && rawPlan.trim() !== '') plan = rawPlan.trim()
    }

    const entries: ZaiLimitEntry[] = []
    for (const limit of limits) {
      if (!isRecord(limit)) continue
      const entry = readLimitEntry(limit)
      if (entry) entries.push(entry)
    }

    const tokenLimits = entries
      .filter((entry) => entry.type === 'TOKENS_LIMIT')
      .sort(
        (a, b) =>
          (windowMinutesOf(a) ?? Number.MAX_SAFE_INTEGER) -
          (windowMinutesOf(b) ?? Number.MAX_SAFE_INTEGER),
      )
    const timeLimit = entries.find((entry) => entry.type === 'TIME_LIMIT') ?? null
    const sessionTokenLimit = tokenLimits.length >= 2 ? (tokenLimits[0] ?? null) : null
    const tokenLimit =
      sessionTokenLimit !== null ? (tokenLimits.at(-1) ?? null) : (tokenLimits[0] ?? null)

    const toWindow = (entry: ZaiLimitEntry): UsageWindow => {
      const hasReset = entry.nextResetTime !== null && entry.nextResetTime > 0
      return {
        providerId: this.id,
        providerName: this.name,
        label: labelOf(entry),
        usedPercent: usedPercentOf(entry) ?? 0,
        resetText: hasReset
          ? resetDuration((entry.nextResetTime ?? 0) - context.now.getTime())
          : null,
        resetAt: hasReset ? new Date(entry.nextResetTime ?? 0).toISOString() : null,
      }
    }

    const windows: UsageWindow[] = []
    const primary = sessionTokenLimit ?? tokenLimit ?? timeLimit
    if (primary) windows.push(toWindow(primary))
    if (sessionTokenLimit !== null && tokenLimit) windows.push(toWindow(tokenLimit))
    if (tokenLimit && timeLimit) windows.push(toWindow(timeLimit))

    if (windows.length === 0) {
      throw new HttpError('Zai response did not contain usable limit entries.')
    }
    return { kind: 'metric', providerId: this.id, providerName: this.name, plan, windows }
  }
}
