import type { WarmupTarget } from '@shared/types'
import {
  getBoolean,
  getNumber,
  getRecord,
  getString,
  isRecord,
  parseDateValue,
} from '../../core/Json'

export interface AntigravityModel {
  id: string
  displayName: string
  recommended: boolean
  supportsThinking: boolean
  quotaResetAtMs: number | null
  quotaRemainingFraction: number | null
}

const STOP_WORDS = new Set([
  'and',
  'or',
  'the',
  'for',
  'with',
  'model',
  'models',
  'quota',
  'limit',
  'remaining',
  'window',
  'session',
  'five',
  'hour',
  'hours',
  'daily',
  'weekly',
  'monthly',
  '5h',
  '1h',
  '24h',
  '7d',
  '30d',
  'high',
  'low',
  'medium',
  'fast',
  'preview',
  'experimental',
  'placeholder',
])

const THIRD_PARTY_MODEL_TOKENS = new Set(['claude', 'gpt', 'openai', 'anthropic', 'oss', 'llama'])
const GOOGLE_MODEL_TOKENS = new Set(['gemini', 'gemma', 'palm', 'imagen', 'veo'])
const RESET_TIME_TOLERANCE_MS = 60_000
const FRACTION_TOLERANCE = 0.02

export const stripWindowSuffix = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .replace(/[-_\s]+(?:5h|1h|24h|7d|30d|session|hourly|daily|weekly|monthly)$/i, '')
    .trim()

export const deriveAntigravityPoolKey = (
  groupName: string | null,
  bucketId: string | null,
  fallbackLabel: string,
): string => {
  const normalizedGroup = groupName?.trim().toLowerCase() ?? ''
  const normalizedBucket = bucketId ? stripWindowSuffix(bucketId) : ''
  if (normalizedGroup && normalizedBucket) return `${normalizedGroup}::${normalizedBucket}`
  if (normalizedBucket) return normalizedBucket
  if (normalizedGroup) return normalizedGroup
  return fallbackLabel.trim().toLowerCase() || 'default'
}

export const extractTokens = (value: string): string[] => {
  const raw = value.toLowerCase().split(/[^a-z0-9]+/)
  const tokens: string[] = []
  const seen = new Set<string>()
  for (const part of raw) {
    if (part.length < 2) continue
    if (/^\d+$/.test(part)) continue
    if (STOP_WORDS.has(part)) continue
    if (seen.has(part)) continue
    seen.add(part)
    tokens.push(part)
  }
  return tokens
}

export const parseAntigravityModels = (root: Record<string, unknown>): AntigravityModel[] => {
  const models = root.models
  if (!isRecord(models)) return []
  const parsed: AntigravityModel[] = []
  for (const [id, rawValue] of Object.entries(models)) {
    if (id.trim() === '') continue
    const record = isRecord(rawValue) ? rawValue : {}
    if (getBoolean(record, 'isInternal')) continue
    const quotaInfo = getRecord(record, 'quotaInfo', 'quota_info')
    const resetDate = quotaInfo
      ? parseDateValue(getString(quotaInfo, 'resetTime', 'reset_time'))
      : null
    const remainingFraction = quotaInfo
      ? getNumber(quotaInfo, 'remainingFraction', 'remaining_fraction')
      : null
    parsed.push({
      id,
      displayName: getString(record, 'displayName', 'display_name') ?? id,
      recommended: getBoolean(record, 'recommended'),
      supportsThinking: getBoolean(record, 'supportsThinking'),
      quotaResetAtMs: resetDate ? resetDate.getTime() : null,
      quotaRemainingFraction: remainingFraction,
    })
  }
  return parsed
}

const isThirdPartyModel = (modelTokens: Set<string>): boolean => {
  for (const token of modelTokens) {
    if (THIRD_PARTY_MODEL_TOKENS.has(token)) return true
  }
  for (const token of modelTokens) {
    if (GOOGLE_MODEL_TOKENS.has(token)) return false
  }
  return false
}

export const rankModelsForTarget = (
  models: readonly AntigravityModel[],
  target: WarmupTarget,
): AntigravityModel[] => {
  if (models.length === 0) return []

  const explicitIds = new Set((target.modelIds ?? []).map((id) => id.toLowerCase()))
  const targetTokens = new Set<string>([
    ...extractTokens(target.groupName ?? ''),
    ...extractTokens(target.bucketId ? stripWindowSuffix(target.bucketId) : ''),
  ])
  const hasThirdPartyHint =
    targetTokens.has('3p') ||
    targetTokens.has('partner') ||
    targetTokens.has('thirdparty') ||
    (target.bucketId !== null &&
      target.bucketId !== undefined &&
      /^3p(?:[-_]|$)/i.test(target.bucketId.trim()))

  const targetResetAtMs = target.resetAt
    ? (parseDateValue(target.resetAt)?.getTime() ?? null)
    : null
  const targetRemainingFraction =
    typeof target.remainingFraction === 'number' && Number.isFinite(target.remainingFraction)
      ? target.remainingFraction
      : null

  const hasAnyTargetSignal =
    explicitIds.size > 0 || targetTokens.size > 0 || hasThirdPartyHint || targetResetAtMs !== null

  if (!hasAnyTargetSignal) {
    return [...models].sort((a, b) => Number(b.recommended) - Number(a.recommended))
  }

  const scored = models.map((model, index) => {
    const modelTokens = new Set<string>([
      ...extractTokens(model.id),
      ...extractTokens(model.displayName),
    ])

    let score = 0
    let matched = false

    if (explicitIds.has(model.id.toLowerCase())) {
      score += 1_000
      matched = true
    }

    let exactTokenHits = 0
    let prefixTokenHits = 0
    for (const token of targetTokens) {
      if (token === '3p') continue
      if (modelTokens.has(token)) {
        exactTokenHits += 1
      } else {
        for (const candidate of modelTokens) {
          if (candidate.startsWith(token) || token.startsWith(candidate)) {
            prefixTokenHits += 1
            break
          }
        }
      }
    }

    if (exactTokenHits > 0 || prefixTokenHits > 0) {
      score += exactTokenHits * 200 + prefixTokenHits * 80
      const meaningfulTargetCount = [...targetTokens].filter((token) => token !== '3p').length
      if (meaningfulTargetCount > 0 && exactTokenHits === meaningfulTargetCount) {
        score += 100
      }
      matched = true
    }

    if (hasThirdPartyHint && isThirdPartyModel(modelTokens)) {
      score += 120
      matched = true
    }

    const resetMatches =
      targetResetAtMs !== null &&
      model.quotaResetAtMs !== null &&
      Math.abs(targetResetAtMs - model.quotaResetAtMs) <= RESET_TIME_TOLERANCE_MS

    const fractionMatches =
      targetRemainingFraction !== null &&
      model.quotaRemainingFraction !== null &&
      Math.abs(targetRemainingFraction - model.quotaRemainingFraction) <= FRACTION_TOLERANCE

    if (resetMatches) {
      score += 150
      matched = true
    }
    if (fractionMatches) {
      score += resetMatches || exactTokenHits > 0 ? 100 : 25
    }

    if (matched && model.recommended) {
      score += 20
    }

    return { model, index, score, matched }
  })

  return scored
    .filter((entry) => entry.matched)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map((entry) => entry.model)
}
