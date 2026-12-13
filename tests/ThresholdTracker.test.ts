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
