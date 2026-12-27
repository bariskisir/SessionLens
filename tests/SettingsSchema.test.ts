import { DEFAULT_SETTINGS } from '@shared/defaults'
import { PROVIDER_CATALOG } from '@shared/providers'
import { describe, expect, it } from 'vitest'
import {
  normalizeSettingsPatch,
  parsePersistedSettings,
  settingsPatchSchema,
  settingsSchema,
} from '../src/main/settings/SettingsSchema'

describe('SettingsSchema', () => {
  it('returns defaults with all catalog providers for missing data', () => {
    const result = parsePersistedSettings(null)
    expect(result.providers).toHaveLength(PROVIDER_CATALOG.length)
    expect(result.providers.every((provider) => !provider.enabled)).toBe(true)
    expect(result).toMatchObject({
      theme: 'system',
      accentColor: 'default',
      uiLanguage: 'en',
      settingsRevision: 4,
    })
  })

  it('enables detected providers on first install', () => {
    const result = parsePersistedSettings(null, ['codex', 'claude', 'antigravity', 'deepseek'])
    const enabled = result.providers.filter((provider) => provider.enabled)
    expect(enabled.map((provider) => provider.name).sort()).toEqual(
      ['Antigravity', 'Claude', 'Codex', 'DeepSeek'].sort(),
    )
    expect(result.providers.every((provider) => provider.refreshToken)).toBe(true)
  })

  it('migrates legacy settings documents cleanly', () => {
    const {
      startOnStartup: _a,
      unattendedUpdates: _b,
      accentColor: _d,
      ...withoutStartup
    } = DEFAULT_SETTINGS
    const { position: _c, ...olderVisual } = DEFAULT_SETTINGS.visual
    const result = parsePersistedSettings({
      ...withoutStartup,
      uiLanguage: 'tr',
      navbarPosition: 'left',
      visual: olderVisual,
      notification: {
        ...DEFAULT_SETTINGS.notification,
        telegram: { ...DEFAULT_SETTINGS.notification.telegram, chatId: -100123 },
      },
    })
    expect(result.uiLanguage).toBe('tr')
    expect('navbarPosition' in result).toBe(false)
    expect(result.accentColor).toBe('default')
    expect(result.startOnStartup).toBe(true)
    expect(result.unattendedUpdates).toBe(true)
    expect(result.visual.position).toBe('auto')
    expect(result.notification.telegram.chatId).toBe('-100123')
  })

  it('preserves valid accentColor and falls back on invalid accentColor', () => {
    expect(parsePersistedSettings({ ...DEFAULT_SETTINGS, accentColor: 'orange' }).accentColor).toBe(
      'orange',
    )
    expect(parsePersistedSettings({ ...DEFAULT_SETTINGS, accentColor: 'neon' }).accentColor).toBe(
      'default',
    )
  })

  it('enforces cross-field tray and threshold constraints', () => {
    expect(
      settingsSchema.safeParse({
        ...DEFAULT_SETTINGS,
        showTrayIcon: false,
        minimizeToTrayOnClose: true,
      }).success,
    ).toBe(false)
    expect(
      settingsSchema.safeParse({
        ...DEFAULT_SETTINGS,
        showTrayIcon: false,
        startMinimized: true,
      }).success,
    ).toBe(false)
    expect(
      settingsSchema.safeParse({
        ...DEFAULT_SETTINGS,
        notification: { ...DEFAULT_SETTINGS.notification, high: 90, critical: 90 },
      }).success,
    ).toBe(false)
  })

  it('validates patches strictly and preserves credentials on disabled channels', () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ unknownSetting: true }).success).toBe(false)
    expect(settingsPatchSchema.safeParse({ accentColor: 'invalid' }).success).toBe(false)
    expect(settingsPatchSchema.parse({ theme: 'light' })).toEqual({ theme: 'light' })
    expect(settingsPatchSchema.parse({ accentColor: 'blue' })).toEqual({ accentColor: 'blue' })

    const notification = {
      ...DEFAULT_SETTINGS.notification,
      telegram: { token: 'telegram-token', chatId: '123', enabled: false },
      discord: { webhookUrl: 'https://discord.test/webhook', username: 'Bot', enabled: false },
    }
    expect(normalizeSettingsPatch({ notification }).notification).toMatchObject(notification)
  })
})
