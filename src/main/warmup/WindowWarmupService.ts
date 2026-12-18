import type { AppSettings, UsageWindow, WarmupTarget } from '@shared/types'
import type { AppLogger } from '../logging/Logger'
import {
  createProviderContext,
  isWarmableProvider,
  type Provider,
  type WarmableProvider,
} from '../providers/core/Provider'

const RESET_DRIFT_TOLERANCE_MS = 60_000
const LOW_USAGE_THRESHOLD_PERCENT = 5
const RESET_USAGE_DROP_PERCENT = 5
const MAX_MISSING_CYCLES = 288

type PendingWarmReason = 'reset' | 'moving-reset' | 'idle'

interface WindowObservation {
  usedPercent: number
  resetAtMs: number | null
  warmedForWindow: boolean
  warmedResetAtMs: number | null
  warmedAtMs: number | null
  pendingReason: PendingWarmReason | null
  candidateReason: 'reset' | 'moving-reset' | null
  lastSeenCycle: number
}

interface PendingGroupEntry {
  window: UsageWindow
  observation: WindowObservation
  resetAtMs: number | null
}

const parseResetAtMs = (value: string | null | undefined): number | null => {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

const windowIdentityKey = (window: UsageWindow): string => {
  const providerId = (window.providerId || window.providerName).toLowerCase()
  if (window.bucketId && window.bucketId.trim() !== '') {
    return `${providerId}::bucket::${window.bucketId.trim().toLowerCase()}`
  }
  return `${providerId}::${window.label.trim().toLowerCase()}::${(window.subLabel ?? '').trim().toLowerCase()}`
}

const fallbackTargetForWindow = (window: UsageWindow): WarmupTarget => {
  const providerId = (window.providerId || window.providerName).toLowerCase()
  return {
    key: `${providerId}:${(window.subLabel ?? window.label).trim().toLowerCase()}`,
    bucketId: window.bucketId ?? null,
    groupName: window.subLabel ?? null,
    resetAt: window.resetAt ?? null,
    remainingFraction: Math.max(0, Math.min(1, 1 - window.usedPercent / 100)),
  }
}

const windowPriority = (label: string): number => {
  switch (label.toLowerCase()) {
    case 'session':
    case '5h':
      return 0
    case 'daily':
      return 1
    case 'weekly':
      return 2
    case 'monthly':
      return 3
    default:
      return 4
  }
}

export class WindowWarmupService {
  private readonly warmableProviders: Map<string, WarmableProvider>
  private readonly states = new Map<string, Map<string, WindowObservation>>()
  private cycle = 0
  private running = false

  public constructor(
    providers: readonly Provider[],
    private readonly logger: AppLogger,
  ) {
    this.warmableProviders = new Map(
      providers.filter(isWarmableProvider).map((provider) => [provider.id, provider]),
    )
  }

  public hasPendingConfirmation(): boolean {
    for (const providerState of this.states.values()) {
      for (const observation of providerState.values()) {
        if (observation.candidateReason !== null) return true
      }
    }
    return false
  }

  public async observe(
    windows: readonly UsageWindow[],
    settings: AppSettings,
    now: Date = new Date(),
  ): Promise<void> {
    const enabledProviderIds = new Set<string>()
    for (const provider of settings.providers ?? []) {
      if (!provider.enabled || provider.startWindowAfterReset !== true) continue
      const id = (provider.id ?? provider.name).toLowerCase()
      if (this.warmableProviders.has(id)) enabledProviderIds.add(id)
    }

    if (this.running) return
    this.running = true
    this.cycle += 1

    try {
      for (const providerId of this.states.keys()) {
        if (!enabledProviderIds.has(providerId)) this.states.delete(providerId)
      }

      const context = createProviderContext(settings, now)
      const nowMs = now.getTime()

      for (const providerId of enabledProviderIds) {
        const provider = this.warmableProviders.get(providerId)
        if (!provider) continue

        const currentWindows = new Map<string, UsageWindow>()
        for (const window of windows) {
          const id = (window.providerId || window.providerName).toLowerCase()
          if (id !== providerId) continue
          currentWindows.set(windowIdentityKey(window), window)
        }

        const providerState = this.states.get(providerId)
        if (!providerState) {
          const initial = new Map<string, WindowObservation>()
          for (const [key, window] of currentWindows) {
            initial.set(key, this.createBaseline(window))
          }
          this.states.set(providerId, initial)
          this.logger.debug(
            'WindowWarmupService',
            `${providerId} reset-window starter armed with ${currentWindows.size} window(s).`,
          )
          continue
        }

        const pendingByTarget = new Map<string, PendingGroupEntry[]>()

        for (const [key, current] of currentWindows) {
          const currentResetAtMs = parseResetAtMs(current.resetAt)
          const observation = providerState.get(key)
          if (!observation) {
            providerState.set(key, this.createBaseline(current))
            continue
          }

          if (this.cycle - observation.lastSeenCycle > 1) {
            providerState.set(key, this.createBaseline(current))
            continue
          }

          this.evaluateObservation(observation, current.usedPercent, currentResetAtMs)

          if (observation.pendingReason !== null) {
            const target = current.warmupTarget ?? fallbackTargetForWindow(current)
            const list = pendingByTarget.get(target.key) ?? []
            list.push({ window: current, observation, resetAtMs: observation.resetAtMs })
            pendingByTarget.set(target.key, list)
          }
          observation.lastSeenCycle = this.cycle
        }

        if (pendingByTarget.size > 0) {
          provider.beginWarmCycle?.()
          try {
            for (const entries of pendingByTarget.values()) {
              await this.warmTargetGroup(provider, entries, context, nowMs)
            }
          } finally {
            provider.endWarmCycle?.()
          }
        }

        for (const [key, observation] of providerState) {
          if (this.cycle - observation.lastSeenCycle > MAX_MISSING_CYCLES) {
            providerState.delete(key)
          }
        }
      }
    } finally {
      this.running = false
    }
  }

  private createBaseline(window: UsageWindow): WindowObservation {
    return {
      usedPercent: window.usedPercent,
      resetAtMs: parseResetAtMs(window.resetAt),
      warmedForWindow: false,
      warmedResetAtMs: null,
      warmedAtMs: null,
      pendingReason: null,
      candidateReason: null,
      lastSeenCycle: this.cycle,
    }
  }

  private evaluateObservation(
    observation: WindowObservation,
    currentUsedPercent: number,
    currentResetAtMs: number | null,
  ): void {
    const isMovingReset = (): boolean =>
      currentUsedPercent < LOW_USAGE_THRESHOLD_PERCENT &&
      !observation.warmedForWindow &&
      currentResetAtMs !== null &&
      observation.resetAtMs !== null &&
      currentResetAtMs > observation.resetAtMs + RESET_DRIFT_TOLERANCE_MS

    if (observation.candidateReason !== null) {
      const reason = observation.candidateReason
      observation.candidateReason = null
      const confirmed =
        currentUsedPercent < LOW_USAGE_THRESHOLD_PERCENT && (reason === 'reset' || isMovingReset())
      if (confirmed) {
        observation.warmedForWindow = true
        observation.pendingReason = reason
        observation.usedPercent = currentUsedPercent
        observation.resetAtMs = currentResetAtMs
        return
      }
    }

    if (observation.warmedForWindow && observation.pendingReason === null) {
      if (observation.warmedResetAtMs === null && currentResetAtMs !== null) {
        observation.warmedResetAtMs = currentResetAtMs
      } else if (observation.warmedResetAtMs !== null && currentResetAtMs !== null) {
        const latchedExpiredAtWarm =
          observation.warmedAtMs !== null &&
          observation.warmedResetAtMs <= observation.warmedAtMs + RESET_DRIFT_TOLERANCE_MS &&
          currentResetAtMs > observation.warmedAtMs + RESET_DRIFT_TOLERANCE_MS

        if (latchedExpiredAtWarm) {
          observation.warmedResetAtMs = currentResetAtMs
        } else if (currentResetAtMs > observation.warmedResetAtMs + RESET_DRIFT_TOLERANCE_MS) {
          observation.warmedForWindow = false
          observation.warmedResetAtMs = null
          observation.warmedAtMs = null
        }
      }
    }

    const usageReset =
      observation.usedPercent >= RESET_USAGE_DROP_PERCENT &&
      currentUsedPercent <= observation.usedPercent - RESET_USAGE_DROP_PERCENT &&
      currentUsedPercent < LOW_USAGE_THRESHOLD_PERCENT

    if (usageReset) {
      observation.candidateReason = 'reset'
      return
    }

    if (currentUsedPercent >= LOW_USAGE_THRESHOLD_PERCENT) {
      observation.warmedForWindow = false
      observation.warmedResetAtMs = null
      observation.warmedAtMs = null
      observation.pendingReason = null
      observation.usedPercent = currentUsedPercent
      observation.resetAtMs = currentResetAtMs
      return
    }

    if (isMovingReset()) {
      observation.candidateReason = 'moving-reset'
      return
    }

    if (!observation.warmedForWindow && currentUsedPercent < 1 && observation.usedPercent < 1) {
      observation.warmedForWindow = true
      observation.pendingReason = 'idle'
    }

    observation.usedPercent = currentUsedPercent
    observation.resetAtMs = currentResetAtMs
  }

  private async warmTargetGroup(
    provider: WarmableProvider,
    entries: readonly PendingGroupEntry[],
    context: ReturnType<typeof createProviderContext>,
    nowMs: number,
  ): Promise<void> {
    const primary = [...entries].sort(
      (left, right) => windowPriority(left.window.label) - windowPriority(right.window.label),
    )[0]
    if (!primary) return

    const target = primary.window.warmupTarget ?? fallbackTargetForWindow(primary.window)
    const bucketLabel = primary.window.subLabel ?? primary.window.bucketId ?? primary.window.label
    const reason = primary.observation.pendingReason ?? 'reset'

    try {
      const result = await provider.warmWindow(target, context)
      for (const entry of entries) {
        entry.observation.pendingReason = null
        entry.observation.warmedForWindow = true
        entry.observation.warmedResetAtMs = entry.resetAtMs
        entry.observation.warmedAtMs = nowMs
      }
      this.logger.info(
        'WindowWarmupService',
        `${provider.id} window (${bucketLabel}) warmed with ${result.modelId}.`,
        {
          provider: provider.id,
          bucket: bucketLabel,
          targetKey: target.key,
          model: result.modelId,
          reason,
        },
      )
    } catch (error) {
      this.logger.warn(
        'WindowWarmupService',
        `${provider.id} window (${bucketLabel}) warm-up failed; it will be retried on the next refresh.`,
        error,
      )
    }
  }
}
