import { APP_NAME, APP_REPO } from '@shared/appInfo'
import type { AppSettings, NotificationLevel, UsageWindow } from '@shared/types'
import type { AppLogger } from '../logging/Logger'
import { postJsonRaw } from '../net/HttpClient'
import { formatNotification } from './NotificationFormatter'
import { ThresholdTracker } from './ThresholdTracker'

const SEVERITY_ORDER: readonly NotificationLevel[] = ['critical', 'high', 'reset']
const DISCORD_AVATAR_URL = `https://raw.githubusercontent.com/${APP_REPO}/master/build/icon.png`

export type NativeNotificationEmitter = (level: NotificationLevel, message: string) => void

export class NotificationService {
  private readonly tracker = new ThresholdTracker()

  public constructor(private readonly logger: AppLogger) {}

  public resetBaseline(): void {
    this.tracker.resetBaseline()
  }

  public async sendTestNotification(
    settings: AppSettings,
    emitNative: NativeNotificationEmitter,
  ): Promise<void> {
    const message = formatNotification('critical', 'Test: Limit reached 100%')
    emitNative('critical', message)
    await this.sendRemote(message, settings)
  }

  public async processWindows(
    windows: UsageWindow[],
    settings: AppSettings,
    emitNative: NativeNotificationEmitter,
    confirmed = false,
  ): Promise<boolean> {
    const notification = settings.notification
    const defer = !confirmed && notification.enabled
    const items = this.tracker.evaluate(windows, notification, defer)
    if (!notification.enabled) return false
    if (defer && this.tracker.hasPendingConfirmation()) return true
    if (items.length === 0) return false

    for (const level of SEVERITY_ORDER) {
      const levelItems = items.filter((item) => item.level === level)
      if (levelItems.length === 0) continue

      const message = formatNotification(level, levelItems.map((item) => item.message).join('\n'))
      this.logger.info('NotificationService', 'Usage notification dispatched.', {
        level,
        itemCount: levelItems.length,
        windows: levelItems.map((item) => item.window),
      })
      emitNative(level, message)
      await this.sendRemote(message, settings)
    }
    return false
  }

  private async sendRemote(message: string, settings: AppSettings): Promise<void> {
    const tasks: Promise<void>[] = []
    const { telegram, discord } = settings.notification
    if (telegram.enabled && telegram.token && telegram.chatId) {
      tasks.push(this.sendTelegram(telegram.token, telegram.chatId, message))
    }
    if (discord.enabled && discord.webhookUrl) {
      tasks.push(this.sendDiscord(discord.webhookUrl, discord.username, message))
    }
    await Promise.allSettled(tasks)
  }

  private async sendTelegram(token: string, chatId: string, message: string): Promise<void> {
    try {
      const response = await postJsonRaw(`https://api.telegram.org/bot${token}/sendMessage`, {
        chat_id: chatId,
        text: message,
      })
      await response.body?.cancel().catch(() => undefined)
      if (!response.ok) {
        this.logger.warn('NotificationService', 'Telegram API returned an error.', {
          statusCode: response.status,
        })
      }
    } catch (error) {
      this.logger.warn('NotificationService', 'Failed to send Telegram notification.', error)
    }
  }

  private async sendDiscord(webhookUrl: string, username: string, message: string): Promise<void> {
    try {
      const response = await postJsonRaw(webhookUrl, {
        content: message,
        username: username || APP_NAME,
        avatar_url: DISCORD_AVATAR_URL,
      })
      await response.body?.cancel().catch(() => undefined)
      if (!response.ok) {
        this.logger.warn('NotificationService', 'Discord webhook returned an error.', {
          statusCode: response.status,
        })
      }
    } catch (error) {
      this.logger.warn('NotificationService', 'Failed to send Discord notification.', error)
    }
  }
}
