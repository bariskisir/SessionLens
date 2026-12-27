import { REFRESH_MAX_MINUTES } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { AppSettings, UsageSnapshot, UsageSnapshotEvent } from '@shared/types'
import type { AppLogger } from '../logging/Logger'
import type {
  NativeNotificationEmitter,
  NotificationService,
} from '../notifications/NotificationService'
import type { SettingsStore } from '../settings/SettingsStore'
import { computeIconBars } from '../tray/IconLayout'
import { buildTooltipCards } from '../tray/TooltipCardBuilder'
import type { TrayManager } from '../tray/TrayManager'
import type { WindowWarmupService } from '../warmup/WindowWarmupService'
import type { UsageAggregator } from './UsageAggregator'

const DEFAULT_REFRESH_MINUTES = 5
const CONFIRMATION_DELAY_MS = 10_000
const MIN_DELAY_MS = 0
const MAX_DELAY_MS = 24 * 60 * 60 * 1_000

type WaitWakeReason =
  | { kind: 'scheduled'; anchor: number }
  | { kind: 'manual'; anchor: number }
  | { kind: 'reschedule' }
  | { kind: 'stopped' }

export class UsageScheduler {
  private running = false
  private cancelled = false
  private pendingManualRequestAt: number | null = null
  private wakeWaiter: ((reason: WaitWakeReason) => void) | null = null
  private confirmationCancel: (() => void) | null = null
  private lastSnapshot: UsageSnapshotEvent | null = null

  public constructor(
    private readonly settingsStore: SettingsStore,
    private readonly aggregator: UsageAggregator,
    private readonly tray: Pick<TrayManager, 'setUsage' | 'setTooltip'>,
    private readonly notifications: NotificationService,
    private readonly logger: AppLogger,
    private readonly emitNative: NativeNotificationEmitter,
    private readonly emitSnapshot: (event: UsageSnapshotEvent) => void,
    private readonly warmup?: WindowWarmupService,
  ) {}

  public getSnapshot(): UsageSnapshotEvent | null {
    return this.lastSnapshot
  }

  public requestManualRefresh(): void {
    const requestedAt = Date.now()
    this.pendingManualRequestAt = requestedAt
    this.wakeWaiter?.({ kind: 'manual', anchor: requestedAt })
  }

  public reschedule(): void {
    this.wakeWaiter?.({ kind: 'reschedule' })
  }

  public async start(): Promise<void> {
    if (this.running) throw new Error('The usage refresh loop is already running.')
    this.running = true
    this.cancelled = false
    this.logger.info('UsageScheduler', 'Usage refresh loop starting.')

    try {
      let refreshMinutes = await this.runCycle('initial')
      let scheduleAnchor = Date.now()

      while (!this.cancelled) {
        const wake = await this.waitForNextTrigger(scheduleAnchor, refreshMinutes)
        if (this.cancelled || wake.kind === 'stopped') break
        if (wake.kind === 'reschedule') {
          const settings = await this.settingsStore.loadSettings().catch(() => DEFAULT_SETTINGS)
          refreshMinutes = this.clampRefreshMinutes(settings)
          continue
        }
        refreshMinutes = await this.runCycle(wake.kind === 'manual' ? 'manual' : 'scheduled')
        scheduleAnchor = wake.kind === 'manual' ? wake.anchor : Date.now()
        if (this.pendingManualRequestAt !== null) {
          scheduleAnchor = this.pendingManualRequestAt
          this.pendingManualRequestAt = null
        }
      }
    } finally {
      this.running = false
      this.logger.info('UsageScheduler', 'Usage refresh loop stopped.')
    }
  }

  public stop(): void {
    this.cancelled = true
    this.confirmationCancel?.()
    this.wakeWaiter?.({ kind: 'stopped' })
  }

  public async sendTestNotification(): Promise<void> {
    const settings = await this.settingsStore.loadSettings()
    await this.notifications.sendTestNotification(settings, this.emitNative)
  }

  private async runCycle(trigger: string): Promise<number> {
    const started = Date.now()
    let settings: AppSettings
    try {
      settings = await this.settingsStore.loadSettings()
      const now = new Date()
      let snapshot = await this.aggregator.refresh(settings, now)
      this.publishSnapshot(snapshot, settings, now)
      const notificationsPending = await this.notifications.processWindows(
        snapshot.windows,
        settings,
        this.emitNative,
      )
      await this.warmup?.observe(snapshot.windows, settings, now)
      const warmupPending = this.warmup?.hasPendingConfirmation() ?? false
      let confirmationRefreshed = false

      if ((notificationsPending || warmupPending) && !this.cancelled) {
        this.logger.info('UsageScheduler', 'Usage refresh confirmation scheduled.', {
          trigger,
          delayMs: CONFIRMATION_DELAY_MS,
          notificationsPending,
          warmupPending,
        })
        await this.waitForConfirmationDelay()
        if (!this.cancelled) {
          const confirmNow = new Date()
          snapshot = await this.aggregator.refresh(settings, confirmNow)
          this.publishSnapshot(snapshot, settings, confirmNow)
          await this.notifications.processWindows(snapshot.windows, settings, this.emitNative, true)
          await this.warmup?.observe(snapshot.windows, settings, confirmNow)
          confirmationRefreshed = true
        }
      }

      this.logger.info('UsageScheduler', 'Usage refresh completed.', {
        trigger,
        results: snapshot.results.length,
        windows: snapshot.windows.length,
        durationMs: Date.now() - started,
        confirmationRefreshed,
      })
    } catch (error) {
      this.logger.error('UsageScheduler', 'Usage refresh failed.', error)
      settings = await this.settingsStore.loadSettings().catch(() => DEFAULT_SETTINGS)
    }
    return this.clampRefreshMinutes(settings)
  }

  private publishSnapshot(snapshot: UsageSnapshot, settings: AppSettings, now: Date): void {
    this.tray.setUsage(computeIconBars(snapshot.results, settings.visual.iconLayout))
    const cards = buildTooltipCards(snapshot)
    this.tray.setTooltip(cards, settings.visual.scale)
    this.lastSnapshot = {
      cards,
      scale: settings.visual.scale,
      updatedAt: now.toISOString(),
    }
    this.emitSnapshot(this.lastSnapshot)
  }

  private waitForConfirmationDelay(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.confirmationCancel = null
        resolve()
      }, CONFIRMATION_DELAY_MS)
      this.confirmationCancel = () => {
        clearTimeout(timer)
        this.confirmationCancel = null
        resolve()
      }
    })
  }

  private clampRefreshMinutes(settings: AppSettings): number {
    return Math.min(
      REFRESH_MAX_MINUTES,
      Math.max(1, settings.refresh?.minute ?? DEFAULT_REFRESH_MINUTES),
    )
  }

  private waitForNextTrigger(anchor: number, refreshMinutes: number): Promise<WaitWakeReason> {
    const elapsed = Date.now() - anchor
    const periodMs = refreshMinutes * 60 * 1_000
    const delay = Math.min(
      MAX_DELAY_MS,
      Math.max(MIN_DELAY_MS, elapsed >= periodMs ? 0 : periodMs - elapsed),
    )
    return new Promise<WaitWakeReason>((resolve) => {
      let timer: ReturnType<typeof setTimeout>
      let finished = false
      const finish = (reason: WaitWakeReason): void => {
        if (finished) return
        finished = true
        this.wakeWaiter = null
        clearTimeout(timer)
        resolve(reason)
      }
      timer = setTimeout(() => finish({ kind: 'scheduled', anchor: Date.now() }), delay)
      if (this.cancelled) {
        finish({ kind: 'stopped' })
      } else if (this.pendingManualRequestAt !== null) {
        const latest = this.pendingManualRequestAt
        this.pendingManualRequestAt = null
        finish({ kind: 'manual', anchor: latest })
      } else {
        this.wakeWaiter = (reason) => {
          if (reason.kind === 'manual') this.pendingManualRequestAt = null
          finish(reason)
        }
      }
    })
  }
}
