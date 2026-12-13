import { DEFAULT_SETTINGS } from '@shared/defaults'
import type { AppSettings, NotificationLevel, UsageWindow } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import { NotificationService } from '../src/main/notifications/NotificationService'

afterEach(() => {
  vi.unstubAllGlobals()
})

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

const makeWindow = (overrides: Partial<UsageWindow>): UsageWindow => ({
  providerId: 'claude',
  providerName: 'Claude',
  label: 'Session',
  usedPercent: 30,
  ...overrides,
})

describe('NotificationService', () => {
  it('dispatches in severity order and delivers to Telegram and Discord when enabled', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        urls.push(typeof input === 'string' ? input : input.toString())
        return new Response('ok', { status: 200 })
      }),
    )

    const service = new NotificationService(createLogger())
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      notification: {
        ...DEFAULT_SETTINGS.notification,
        enabled: true,
        telegram: { enabled: true, token: 'bot-token', chatId: '12345' },
        discord: {
          enabled: true,
          webhookUrl: 'https://discord.com/api/webhooks/1/abc',
          username: 'Lens',
        },
      },
    }

    const emitted: Array<{ level: NotificationLevel; message: string }> = []
    const emitNative = (level: NotificationLevel, message: string): void => {
      emitted.push({ level, message })
    }

    await service.processWindows(
      [
        makeWindow({ label: 'Session', usedPercent: 50 }),
        makeWindow({ label: 'Weekly', usedPercent: 50 }),
      ],
      settings,
      emitNative,
    )
    expect(emitted).toEqual([])

    await service.processWindows(
      [
        makeWindow({ label: 'Session', usedPercent: 75 }),
        makeWindow({ label: 'Weekly', usedPercent: 95 }),
      ],
      settings,
      emitNative,
    )

    expect(emitted.map((item) => item.level)).toEqual(['critical', 'high'])
    expect(urls.filter((url) => url.includes('api.telegram.org'))).toHaveLength(2)
    expect(urls.filter((url) => url.includes('discord.com'))).toHaveLength(2)
  })

  it('keeps baseline updated while notifications are disabled', async () => {
    const service = new NotificationService(createLogger())
    const disabled: AppSettings = {
      ...DEFAULT_SETTINGS,
      notification: { ...DEFAULT_SETTINGS.notification, enabled: false },
    }
    const enabled: AppSettings = {
      ...DEFAULT_SETTINGS,
      notification: { ...DEFAULT_SETTINGS.notification, enabled: true },
    }
    const emitNative = vi.fn()

    await service.processWindows([makeWindow({ usedPercent: 50 })], disabled, emitNative)
    await service.processWindows([makeWindow({ usedPercent: 95 })], disabled, emitNative)
    await service.processWindows([makeWindow({ usedPercent: 95 })], enabled, emitNative)

    expect(emitNative).not.toHaveBeenCalled()
  })
})
