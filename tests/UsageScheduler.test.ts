import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { UsageSnapshotEvent } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import type { NotificationService } from '../src/main/notifications/NotificationService'
import type { SettingsStore } from '../src/main/settings/SettingsStore'
import type { UsageAggregator } from '../src/main/usage/UsageAggregator'
import { UsageScheduler } from '../src/main/usage/UsageScheduler'
import type { WindowWarmupService } from '../src/main/warmup/WindowWarmupService'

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

  it('waits 10 seconds and refreshes again before dispatching deferred notifications', async () => {
    vi.useFakeTimers()

    const settingsStore = {
      loadSettings: vi.fn(async () => ({
        ...DEFAULT_SETTINGS,
        refresh: { minute: 5 },
      })),
    } as unknown as SettingsStore

    const makeSnapshot = (usedPercent: number) => ({
      results: [
        {
          kind: 'metric' as const,
          providerId: 'codex',
          providerName: 'Codex',
          windows: [
            {
              providerId: 'codex',
              providerName: 'Codex',
              label: 'Session',
              usedPercent,
            },
          ],
        },
      ],
      windows: [{ providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent }],
    })

    const aggregator = {
      refresh: vi
        .fn()
        .mockResolvedValueOnce(makeSnapshot(60))
        .mockResolvedValueOnce(makeSnapshot(0))
        .mockResolvedValueOnce(makeSnapshot(60)),
    } as unknown as UsageAggregator

    const tray = { setUsage: vi.fn(), setTooltip: vi.fn() }
    const notifications = {
      processWindows: vi
        .fn()
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false),
      sendTestNotification: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationService
    const warmup = {
      observe: vi.fn().mockResolvedValue(undefined),
      hasPendingConfirmation: vi.fn().mockReturnValue(false),
    } as unknown as WindowWarmupService

    const scheduler = new UsageScheduler(
      settingsStore,
      aggregator,
      tray,
      notifications,
      createLogger(),
      vi.fn(),
      vi.fn(),
      warmup,
    )

    const loopPromise = scheduler.start()
    await vi.advanceTimersByTimeAsync(10)
    expect(aggregator.refresh).toHaveBeenCalledTimes(1)

    scheduler.requestManualRefresh()
    await vi.advanceTimersByTimeAsync(10)
    expect(aggregator.refresh).toHaveBeenCalledTimes(2)
    expect(notifications.processWindows).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.anything(),
      expect.any(Function),
    )

    await vi.advanceTimersByTimeAsync(9_000)
    expect(aggregator.refresh).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(aggregator.refresh).toHaveBeenCalledTimes(3)
    expect(notifications.processWindows).toHaveBeenLastCalledWith(
      expect.any(Array),
      expect.anything(),
      expect.any(Function),
      true,
    )

    scheduler.stop()
    await loopPromise
  })

  it('waits 10 seconds and refreshes again when warmup needs confirmation', async () => {
    vi.useFakeTimers()

    const settingsStore = {
      loadSettings: vi.fn(async () => ({
        ...DEFAULT_SETTINGS,
        refresh: { minute: 5 },
      })),
    } as unknown as SettingsStore

    const snapshot = {
      results: [
        {
          kind: 'metric' as const,
          providerId: 'codex',
          providerName: 'Codex',
          windows: [
            {
              providerId: 'codex',
              providerName: 'Codex',
              label: 'Session',
              usedPercent: 0,
            },
          ],
        },
      ],
      windows: [{ providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent: 0 }],
    }

    const aggregator = {
      refresh: vi.fn().mockResolvedValue(snapshot),
    } as unknown as UsageAggregator

    const tray = { setUsage: vi.fn(), setTooltip: vi.fn() }
    const notifications = {
      processWindows: vi.fn().mockResolvedValue(false),
      sendTestNotification: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationService
    const warmup = {
      observe: vi.fn().mockResolvedValue(undefined),
      hasPendingConfirmation: vi.fn().mockReturnValueOnce(true).mockReturnValueOnce(false),
    } as unknown as WindowWarmupService

    const scheduler = new UsageScheduler(
      settingsStore,
      aggregator,
      tray,
      notifications,
      createLogger(),
      vi.fn(),
      vi.fn(),
      warmup,
    )

    const loopPromise = scheduler.start()
    await vi.advanceTimersByTimeAsync(10)
    expect(aggregator.refresh).toHaveBeenCalledTimes(1)
    expect(warmup.observe).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(9_000)
    expect(aggregator.refresh).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(aggregator.refresh).toHaveBeenCalledTimes(2)
    expect(warmup.observe).toHaveBeenCalledTimes(2)

    scheduler.stop()
    await loopPromise
  })
})
