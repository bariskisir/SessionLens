import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { UsageSnapshotEvent } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import type { NotificationService } from '../src/main/notifications/NotificationService'
import type { SettingsStore } from '../src/main/settings/SettingsStore'
import type { UsageAggregator } from '../src/main/usage/UsageAggregator'
import { UsageScheduler } from '../src/main/usage/UsageScheduler'

afterEach(() => {
  vi.useRealTimers()
})

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

describe('UsageScheduler', () => {
  it('runs initial cycle, handles manual refresh, and reschedules promptly when interval changes', async () => {
    vi.useFakeTimers()

    let refreshMinute = 60
    const settingsStore = {
      loadSettings: vi.fn(async () => ({
        ...DEFAULT_SETTINGS,
        refresh: { minute: refreshMinute },
      })),
    } as unknown as SettingsStore

    const aggregator = {
      refresh: vi.fn(async () => ({
        results: [
          {
            kind: 'metric' as const,
            providerId: 'codex',
            providerName: 'Codex',
            windows: [
              { providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent: 30 },
            ],
          },
        ],
        windows: [
          { providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent: 30 },
        ],
      })),
    } as unknown as UsageAggregator

    const tray = { setUsage: vi.fn(), setTooltip: vi.fn() }
    const notifications = {
      processWindows: vi.fn().mockResolvedValue(undefined),
      sendTestNotification: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationService
    const snapshots: UsageSnapshotEvent[] = []

    const scheduler = new UsageScheduler(
      settingsStore,
      aggregator,
      tray,
      notifications,
      createLogger(),
      vi.fn(),
      (event) => snapshots.push(event),
    )

    const loopPromise = scheduler.start()
    await vi.advanceTimersByTimeAsync(10)
    expect(aggregator.refresh).toHaveBeenCalledTimes(1)
    expect(snapshots).toHaveLength(1)

    refreshMinute = 1
    scheduler.reschedule()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(aggregator.refresh).toHaveBeenCalledTimes(2)

    scheduler.requestManualRefresh()
    await vi.advanceTimersByTimeAsync(10)
    expect(aggregator.refresh).toHaveBeenCalledTimes(3)

    scheduler.stop()
    await loopPromise
  })
})
