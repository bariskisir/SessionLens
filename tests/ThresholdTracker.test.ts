import type { NotificationSettings, UsageWindow } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { ThresholdTracker } from '../src/main/notifications/ThresholdTracker'

const notification = (overrides: Partial<NotificationSettings> = {}): NotificationSettings => ({
  high: 70,
  critical: 90,
  telegram: { token: null, chatId: '', enabled: false },
  discord: { webhookUrl: null, username: 'Session Lens', enabled: false },
  enabled: true,
  ...overrides,
})

const usageWindow = (overrides: Partial<UsageWindow> = {}): UsageWindow => ({
  providerId: 'claude',
  providerName: 'Claude',
  label: 'Session',
  usedPercent: 40,
  ...overrides,
})

const resetAt = (hours: number): string => new Date(Date.UTC(2026, 0, 1, hours, 0, 0)).toISOString()

describe('ThresholdTracker', () => {
  it('captures baseline on first observation without notifying', () => {
    const tracker = new ThresholdTracker()
    expect(tracker.evaluate([usageWindow({ usedPercent: 100 })], notification())).toEqual([])
  })

  it('escalates from high to critical to 100% and latches against jitter', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()

    expect(tracker.evaluate([usageWindow({ usedPercent: 60 })], settings)).toEqual([])

    const high = tracker.evaluate([usageWindow({ usedPercent: 72 })], settings)
    expect(high.map((item) => item.level)).toEqual(['high'])

    const critical = tracker.evaluate([usageWindow({ usedPercent: 92 })], settings)
    expect(critical.map((item) => item.level)).toEqual(['critical'])

    const full = tracker.evaluate([usageWindow({ usedPercent: 100 })], settings)
    expect(full.map((item) => item.level)).toEqual(['critical'])
    expect(full[0]?.message).toContain('100%')

    expect(tracker.evaluate([usageWindow({ usedPercent: 99.8 })], settings)).toEqual([])
    expect(tracker.evaluate([usageWindow({ usedPercent: 100 })], settings)).toEqual([])
  })

  it('requires leaving hysteresis band before re-announcing a threshold', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()

    expect(tracker.evaluate([usageWindow({ usedPercent: 50 })], settings)).toEqual([])
    expect(tracker.evaluate([usageWindow({ usedPercent: 71 })], settings)).toHaveLength(1)
    expect(tracker.evaluate([usageWindow({ usedPercent: 66 })], settings)).toEqual([])
    expect(tracker.evaluate([usageWindow({ usedPercent: 64 })], settings)).toEqual([])
    expect(tracker.evaluate([usageWindow({ usedPercent: 72 })], settings)).toHaveLength(1)
  })

  it('announces reset once, re-arms after usage, and rebaselines after outage', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 95, resetAt: resetAt(0) })], settings),
    ).toEqual([])
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: resetAt(5) })], settings),
    ).toMatchObject([{ level: 'reset' }])
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: resetAt(10) })], settings),
    ).toEqual([])

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 25, resetAt: resetAt(10) })], settings),
    ).toEqual([])
    expect(tracker.evaluate([], settings)).toEqual([])
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 100, resetAt: resetAt(10) })], settings),
    ).toEqual([])
  })

  it('defers notification-producing results and restores state when confirmation rejects them', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 82, resetAt: resetAt(10) })], settings),
    ).toEqual([])
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: resetAt(15) })], settings, true),
    ).toEqual([])
    expect(tracker.hasPendingConfirmation()).toBe(true)

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 82, resetAt: resetAt(10) })], settings),
    ).toEqual([])
    expect(tracker.hasPendingConfirmation()).toBe(false)
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: resetAt(15) })], settings),
    ).toMatchObject([{ level: 'reset', message: 'Claude Session reset to 0%' }])
  })

  it('confirms an early reset without consulting resetAt when the second reading persists', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()
    const futureResetAt = resetAt(23)

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 80, resetAt: futureResetAt })], settings),
    ).toEqual([])
    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: futureResetAt })], settings, true),
    ).toEqual([])
    expect(tracker.hasPendingConfirmation()).toBe(true)

    expect(
      tracker.evaluate([usageWindow({ usedPercent: 0, resetAt: futureResetAt })], settings),
    ).toMatchObject([{ level: 'reset', message: 'Claude Session reset to 0%' }])
    expect(tracker.hasPendingConfirmation()).toBe(false)
  })

  it('includes the reset date and time in the 100% notification', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()
    const resetDate = new Date(2026, 0, 2, 14, 35, 0)

    expect(
      tracker.evaluate(
        [usageWindow({ usedPercent: 95, resetAt: resetDate.toISOString() })],
        settings,
      ),
    ).toEqual([])
    const full = tracker.evaluate(
      [usageWindow({ usedPercent: 100, resetAt: resetDate.toISOString() })],
      settings,
    )
    expect(full).toHaveLength(1)
    expect(full[0]?.message).toContain('100%')
    expect(full[0]?.message).toContain('Resets at 02.01.2026 14:35')
  })

  it('deduplicates repeated bucket identities before evaluating', () => {
    const tracker = new ThresholdTracker()
    const settings = notification()

    expect(
      tracker.evaluate(
        [usageWindow({ usedPercent: 40 }), usageWindow({ usedPercent: 40 })],
        settings,
      ),
    ).toEqual([])
    expect(
      tracker.evaluate(
        [usageWindow({ usedPercent: 100 }), usageWindow({ usedPercent: 40 })],
        settings,
      ),
    ).toHaveLength(1)
    expect(
      tracker.evaluate(
        [usageWindow({ usedPercent: 100 }), usageWindow({ usedPercent: 40 })],
        settings,
      ),
    ).toEqual([])
  })
})
