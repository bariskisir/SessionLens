import type { NotificationLevel, NotificationSettings, UsageWindow } from '@shared/types'

export interface ThresholdNotification {
  level: NotificationLevel
  message: string
  window: {
    providerId: string
    providerName: string
    label: string
    subLabel: string | null
  }
}

type ThresholdLevel = 'high' | 'critical'

interface WindowNotificationState {
  usedPercent: number
  resetAt: string | null
  notifiedLevel: ThresholdLevel | null
  fullNotified: boolean
  resetArmed: boolean
  lastSeenCycle: number
}

const THRESHOLD_HYSTERESIS_PERCENT = 5
const RESET_MIN_DROP_PERCENT = 10
const RESET_REARM_PERCENT = 10
const MAX_MISSING_CYCLES = 288

const windowKey = (window: UsageWindow): string => {
  const provider = window.providerId || window.providerName
  if (window.bucketId) return `${provider}\u0000bucket\u0000${window.bucketId}`
  return `${provider}\u0000${window.label}\u0000${window.subLabel ?? ''}`
}

const windowLabel = (window: UsageWindow): string =>
  window.subLabel ? `${window.label} (${window.subLabel})` : window.label

const displayPercent = (fraction: number): number => Math.round(fraction * 100)

const clampPercent = (value: number): number => {
  if (!Number.isFinite(value)) return 0
  return Math.min(100, Math.max(0, value))
}

const parseTime = (value: string | null | undefined): number | null => {
  if (value == null) return null
  const parsed = new Date(value).getTime()
  return Number.isNaN(parsed) ? null : parsed
}

const normalizeResetAt = (value: string | null | undefined): string | null => {
  const parsed = parseTime(value)
  return parsed === null ? null : new Date(parsed).toISOString()
}

const formatResetDateTime = (value: string): string => {
  const date = new Date(value)
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${day}.${month}.${date.getFullYear()} ${hours}:${minutes}`
}

const levelForFraction = (
  fraction: number,
  high: number,
  critical: number,
): ThresholdLevel | null => {
  if (fraction >= critical) return 'critical'
  if (fraction >= high) return 'high'
  return null
}

const dedupeWindows = (windows: UsageWindow[]): UsageWindow[] => {
  const byKey = new Map<string, UsageWindow>()
  for (const window of windows) {
    if (!Number.isFinite(window.usedPercent)) continue
    const key = windowKey(window)
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { ...window })
      continue
    }
    const existingResetAt = parseTime(existing.resetAt) ?? Number.NEGATIVE_INFINITY
    const candidateResetAt = parseTime(window.resetAt) ?? Number.NEGATIVE_INFINITY
    if (
      window.usedPercent > existing.usedPercent ||
      (window.usedPercent === existing.usedPercent && candidateResetAt > existingResetAt)
    ) {
      byKey.set(key, { ...window })
    }
  }
  return [...byKey.values()]
}

export class ThresholdTracker {
  private readonly states = new Map<string, WindowNotificationState>()
  private cycle = 0
  private pendingConfirmation = false

  public evaluate(
    currentWindows: UsageWindow[],
    notification: NotificationSettings,
    deferNotifications = false,
  ): ThresholdNotification[] {
    const checkpoint = deferNotifications ? this.createCheckpoint() : null
    this.cycle += 1
    this.pendingConfirmation = false
    const high = clampPercent(notification.high) / 100
    const critical = clampPercent(notification.critical) / 100
    const thresholdGapPercent = Math.max(0, (critical - high) * 100)
    const hysteresisPercent = Math.min(
      THRESHOLD_HYSTERESIS_PERCENT,
      Math.max(0.5, thresholdGapPercent / 2),
    )
    const highHysteresis = hysteresisPercent / 100
    const criticalHysteresis = hysteresisPercent / 100
    const notifications: ThresholdNotification[] = []

    for (const current of dedupeWindows(currentWindows)) {
      const key = windowKey(current)
      const currentPercent = clampPercent(current.usedPercent)
      const currentFraction = currentPercent / 100
      const currentResetAt = normalizeResetAt(current.resetAt)
      const state = this.states.get(key)

      if (!state) {
        this.states.set(key, {
          usedPercent: currentPercent,
          resetAt: currentResetAt,
          notifiedLevel: levelForFraction(currentFraction, high, critical),
          fullNotified: currentFraction >= 1,
          resetArmed: true,
          lastSeenCycle: this.cycle,
        })
        continue
      }

      if (this.cycle - state.lastSeenCycle > 1) {
        state.usedPercent = currentPercent
        state.resetAt = currentResetAt
        state.notifiedLevel = levelForFraction(currentFraction, high, critical)
        state.fullNotified = currentFraction >= 1
        state.resetArmed = true
        state.lastSeenCycle = this.cycle
        continue
      }

      const previousPercent = state.usedPercent
      const previousFraction = previousPercent / 100
      const windowMeta = {
        providerId: current.providerId,
        providerName: current.providerName,
        label: current.label,
        subLabel: current.subLabel ?? null,
      }

      const dropPercent = previousPercent - currentPercent
      const meaningfulDrop =
        previousPercent >= RESET_MIN_DROP_PERCENT && dropPercent >= RESET_MIN_DROP_PERCENT
      const resetDetected =
        currentFraction < previousFraction &&
        state.resetArmed &&
        meaningfulDrop &&
        currentPercent <= RESET_REARM_PERCENT

      if (resetDetected) {
        notifications.push({
          level: 'reset',
          message: `${current.providerName} ${windowLabel(current)} reset to ${displayPercent(currentFraction)}%`,
          window: windowMeta,
        })
        state.notifiedLevel = levelForFraction(currentFraction, high, critical)
        state.fullNotified = currentFraction >= 1
        state.resetArmed = false
      } else if (currentFraction >= critical) {
        if (currentFraction >= 1 && !state.fullNotified) {
          const resetAtText = currentResetAt
            ? ` Resets at ${formatResetDateTime(currentResetAt)}`
            : ''
          notifications.push({
            level: 'critical',
            message: `${current.providerName} ${windowLabel(current)} at 100% — limit reached!${resetAtText}`,
            window: windowMeta,
          })
          state.notifiedLevel = 'critical'
          state.fullNotified = true
        } else if (state.notifiedLevel !== 'critical') {
          notifications.push({
            level: 'critical',
            message: `${current.providerName} ${windowLabel(current)} at ${displayPercent(currentFraction)}% — critically high!`,
            window: windowMeta,
          })
          state.notifiedLevel = 'critical'
        }
      } else if (currentFraction >= high) {
        if (state.notifiedLevel === null) {
          notifications.push({
            level: 'high',
            message: `${current.providerName} ${windowLabel(current)} at ${displayPercent(currentFraction)}% — approaching limit`,
            window: windowMeta,
          })
          state.notifiedLevel = 'high'
        } else if (
          state.notifiedLevel === 'critical' &&
          currentFraction < critical - criticalHysteresis
        ) {
          state.notifiedLevel = 'high'
          state.fullNotified = false
        }
      } else if (state.notifiedLevel === 'critical' && currentFraction >= high - highHysteresis) {
        state.notifiedLevel = 'high'
        state.fullNotified = false
      } else if (state.notifiedLevel !== null && currentFraction < high - highHysteresis) {
        state.notifiedLevel = null
        state.fullNotified = false
      }

      if (currentPercent >= RESET_REARM_PERCENT) state.resetArmed = true

      state.usedPercent = currentPercent
      state.resetAt = currentResetAt
      state.lastSeenCycle = this.cycle
    }

    this.pruneExpiredStates()

    if (checkpoint && notifications.length > 0) {
      this.restoreCheckpoint(checkpoint)
      this.pendingConfirmation = true
      return []
    }

    return notifications
  }

  public hasPendingConfirmation(): boolean {
    return this.pendingConfirmation
  }

  public resetBaseline(): void {
    this.states.clear()
    this.cycle = 0
    this.pendingConfirmation = false
  }

  private createCheckpoint(): {
    cycle: number
    states: Map<string, WindowNotificationState>
  } {
    return {
      cycle: this.cycle,
      states: new Map([...this.states].map(([key, state]) => [key, { ...state }])),
    }
  }

  private restoreCheckpoint(checkpoint: {
    cycle: number
    states: Map<string, WindowNotificationState>
  }): void {
    this.states.clear()
    for (const [key, state] of checkpoint.states) {
      this.states.set(key, state)
    }
    this.cycle = checkpoint.cycle
  }

  private pruneExpiredStates(): void {
    for (const [key, state] of this.states) {
      if (this.cycle - state.lastSeenCycle > MAX_MISSING_CYCLES) this.states.delete(key)
    }
  }
}
