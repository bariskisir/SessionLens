import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow, WarmupTarget } from '@shared/types'
import { HttpError } from '../../../net/HttpClient'
import type { AuthStore } from '../../core/FileAuthStore'
import { capitalize, resetDuration } from '../../core/Formatting'
import { clampPercent, getArray, getNumber, getString, isRecord } from '../../core/Json'
import { OAuthProvider } from '../../core/OAuthProvider'
import type {
  ProviderQueryContext,
  ProviderWarmupResult,
  WarmableProvider,
} from '../../core/Provider'
import type { AntigravityAuth } from './AntigravityAuthStore'
import { AntigravityClient } from './AntigravityClient'
import { deriveAntigravityPoolKey, rankModelsForTarget } from './AntigravityModelMatcher'

const windowRank = (label: string): number => {
  switch (label) {
    case 'Session':
      return 0
    case 'Daily':
      return 1
    case 'Weekly':
      return 2
    case 'Monthly':
      return 3
    default:
      return 4
  }
}

const mapWindowLabel = (label: string): string => (label === '5h' ? 'Session' : label)

export const readAntigravityPlanLabel = (tierId: string | null): string | null => {
  if (!tierId || tierId.trim() === '') return null
  const normalized = tierId.trim().toLowerCase()
  if (normalized.includes('ultra')) return 'Ultra'
  if (normalized.includes('pro')) return 'Pro'
  if (normalized.includes('advanced')) return 'Advanced'
  if (normalized.includes('team')) return 'Team'
  if (normalized.includes('business')) return 'Business'
  if (normalized.includes('enterprise')) return 'Enterprise'
  if (normalized.includes('standard')) return 'Standard'
  if (normalized.includes('free')) return 'Free'
  const parts = tierId.split('-', 2)
  return capitalize(parts[0] ?? tierId)
}

const extractModelIds = (source: Record<string, unknown>): string[] => {
  const candidates = getArray(source, 'modelIds', 'model_ids', 'models')
  if (!candidates) return []
  const ids: string[] = []
  for (const item of candidates) {
    if (typeof item === 'string' && item.trim() !== '') {
      ids.push(item.trim())
    } else if (isRecord(item)) {
      const id = getString(item, 'modelId', 'model_id', 'id', 'name')
      if (id && id.trim() !== '') ids.push(id.trim())
    }
  }
  return ids
}

const isRecoverableCandidateError = (error: unknown): boolean =>
  error instanceof HttpError &&
  (error.statusCode === 400 ||
    error.statusCode === 404 ||
    error.message.includes('HTTP 400') ||
    error.message.includes('HTTP 404'))

export class AntigravityProvider
  extends OAuthProvider<AntigravityAuth>
  implements WarmableProvider
{
  public constructor(
    private readonly authStore: AuthStore<AntigravityAuth>,
    private readonly client: AntigravityClient = new AntigravityClient(),
  ) {
    super(requireProviderDescriptor('antigravity'))
  }

  public beginWarmCycle(): void {
    this.client.beginWarmCycle()
  }

  public endWarmCycle(): void {
    this.client.endWarmCycle()
  }

  public async warmWindow(
    target: WarmupTarget,
    context: ProviderQueryContext,
  ): Promise<ProviderWarmupResult> {
    const executed = await this.executeAuthenticated(context, async (auth) => {
      const models = await this.client.fetchModels(auth)
      const candidates = rankModelsForTarget(models, target)
      if (candidates.length === 0) {
        const label = target.groupName ?? target.bucketId ?? target.key
        throw new HttpError(
          `Antigravity quota bucket '${label}' did not match any available model.`,
        )
      }

      let lastError: unknown = null
      for (const candidate of candidates) {
        try {
          await this.client.sendWarmupPrompt(auth, candidate)
          return { modelId: candidate.id }
        } catch (error) {
          lastError = error
          if (isRecoverableCandidateError(error)) continue
          throw error
        }
      }
      throw lastError ?? new HttpError('Antigravity warm-up failed for all candidate models.')
    })

    if (!executed) {
      throw new HttpError('Antigravity credentials were not found.')
    }
    return executed.result
  }

  protected getAuthStore(): AuthStore<AntigravityAuth> {
    return this.authStore
  }

  protected shouldRefresh(auth: AntigravityAuth, now: Date): boolean {
    return (
      Boolean(auth.refreshToken) &&
      (auth.expiry === null ||
        auth.expiry === undefined ||
        now.getTime() >= new Date(auth.expiry).getTime())
    )
  }

  protected refreshAuth(auth: AntigravityAuth, now: Date): Promise<AntigravityAuth> {
    return this.client.refreshToken(auth, now)
  }

  protected fetchUsage(auth: AntigravityAuth): Promise<unknown> {
    return this.client.fetchQuotaSummary(auth)
  }

  protected buildResult(raw: unknown, _auth: AntigravityAuth, now: Date): MetricResult {
    if (!isRecord(raw)) {
      throw new HttpError('Antigravity quota response was not a JSON object.')
    }
    const groups = raw.groups
    if (!Array.isArray(groups)) {
      throw new HttpError('Antigravity quota response did not contain groups.')
    }

    const entries: Array<{ groupIndex: number; window: UsageWindow }> = []
    for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
      const group = groups[groupIndex]
      if (!isRecord(group)) continue
      const rawGroupName = getString(group, 'displayName') ?? ''
      const groupName = rawGroupName.replace(/models/i, '').trim()
      const groupModelIds = extractModelIds(group)
      const buckets = group.buckets
      if (!Array.isArray(buckets)) continue

      for (const bucket of buckets) {
        if (!isRecord(bucket)) continue
        const remainingFraction = getNumber(bucket, 'remainingFraction')
        if (remainingFraction === null) continue

        const bucketId = getString(bucket, 'bucketId', 'id')
        const rawWindow = getString(bucket, 'window') ?? ''
        const windowLabel = mapWindowLabel(capitalize(rawWindow))
        const usedPercent = clampPercent((1 - remainingFraction) * 100)
        const resetTimeRaw = getString(bucket, 'resetTime')
        let resetText: string | null = null
        let resetAt: string | null = null
        if (resetTimeRaw) {
          const parsed = new Date(resetTimeRaw)
          if (!Number.isNaN(parsed.getTime())) {
            resetAt = parsed.toISOString()
            resetText = resetDuration(parsed.getTime() - now.getTime())
          }
        }

        const bucketModelIds = extractModelIds(bucket)
        const modelIds = [...new Set([...bucketModelIds, ...groupModelIds])]
        const label = windowLabel || groupName
        const subLabel = windowLabel && groupName ? groupName : null
        const poolKey = deriveAntigravityPoolKey(groupName || null, bucketId, label)

        const warmupTarget: WarmupTarget = {
          key: `antigravity:${poolKey}`,
          bucketId: bucketId ?? null,
          groupName: groupName || rawGroupName || null,
          ...(modelIds.length > 0 ? { modelIds } : {}),
          resetAt,
          remainingFraction,
        }

        entries.push({
          groupIndex,
          window: {
            providerId: this.id,
            providerName: this.name,
            label,
            usedPercent,
            resetText,
            resetAt,
            subLabel,
            bucketId: bucketId ?? null,
            warmupTarget,
          },
        })
      }
    }

    if (entries.length === 0) {
      throw new HttpError('Antigravity quota response did not contain usable buckets.')
    }

    entries.sort((left, right) => {
      if (left.groupIndex !== right.groupIndex) return left.groupIndex - right.groupIndex
      return windowRank(left.window.label) - windowRank(right.window.label)
    })

    return {
      kind: 'metric',
      providerId: this.id,
      providerName: this.name,
      plan: readAntigravityPlanLabel(this.client.getTierId()),
      windows: entries.map((entry) => entry.window),
    }
  }
}
