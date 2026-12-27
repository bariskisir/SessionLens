import { APP_LOCALES } from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { describe, expect, it, vi } from 'vitest'
import {
  addBarProvider,
  maxBarWeightFor,
  removeBarProvider,
  reorderBarProviders,
  updateBarWeight,
} from '../src/renderer/src/utils/trayLayout'
import { LOCALE_RESOURCES, resolveInitialLocale, translate } from '../src/renderer/src/i18n'
import { AppStore } from '../src/renderer/src/state/AppStore'
import {
  applySettingsPatch,
  SettingsPersistenceQueue,
} from '../src/renderer/src/state/SettingsPersistenceQueue'
import { formatDate } from '../src/renderer/src/utils/formatters'

const flattenKeys = (obj: Record<string, unknown>, prefix = ''): string[] => {
  const keys: string[] = []
  for (const [key, value] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${key}` : key
    if (value && typeof value === 'object') {
      keys.push(...flattenKeys(value as Record<string, unknown>, next))
    } else {
      keys.push(next)
    }
  }
  return keys.sort()
}

describe('AppStore', () => {
  it('hydrates once and notifies subscribers on state transitions', () => {
    const store = new AppStore()
    const listener = vi.fn()
    const unsubscribe = store.subscribe(listener)

    store.hydrate({
      settings: { ...DEFAULT_SETTINGS, theme: 'dark' },
      platform: 'win32',
      version: '1.6.0',
      environmentApiKeys: { OPENAI_API_KEY: 'env-key' },
    })
    store.hydrate({
      settings: { ...DEFAULT_SETTINGS, theme: 'light' },
      platform: 'linux',
      version: '9.9.9',
      environmentApiKeys: {},
    })

    expect(store.getState().initialized).toBe(true)
    expect(store.getState().settings.theme).toBe('dark')
    expect(store.getState().version).toBe('1.6.0')

    store.setSettingsSection('providers')
    expect(store.getState().settingsSection).toBe('providers')

    store.setSettingsSection('system')
    expect(store.getState().settingsSection).toBe('system')

    expect(store.getState().settingsSidebarCollapsed).toBe(false)
    store.setSettingsSidebarCollapsed(true)
    store.setSettingsSidebarCollapsed(true)
    expect(store.getState().settingsSidebarCollapsed).toBe(true)
    store.setSettingsSidebarCollapsed(false)
    expect(store.getState().settingsSidebarCollapsed).toBe(false)

    store.setUpdateState({ state: 'checking' })
    expect(store.getState().update.state).toBe('checking')

    expect(listener).toHaveBeenCalledTimes(6)
    unsubscribe()
  })
})

describe('SettingsPersistenceQueue', () => {
  it('executes queued writes strictly in order even after a failure', async () => {
    const queue = new SettingsPersistenceQueue()
    const order: string[] = []

    const first = queue.enqueue({ theme: 'dark' }, async () => {
      order.push('first')
      throw new Error('disk busy')
    })
    const second = queue.enqueue({ theme: 'light' }, async () => {
      order.push('second')
      return { ...DEFAULT_SETTINGS, theme: 'light' }
    })

    await expect(first).rejects.toThrow('disk busy')
    await expect(second).resolves.toMatchObject({ theme: 'light' })
    expect(order).toEqual(['first', 'second'])
  })

  it('merges partial patches onto settings without mutating the original snapshot', () => {
    const original = structuredClone(DEFAULT_SETTINGS)
    const updated = applySettingsPatch(original, {
      theme: 'dark',
      pageZoom: 1.2,
      alwaysOnTop: true,
    })

    expect(updated.theme).toBe('dark')
    expect(updated.pageZoom).toBe(1.2)
    expect(updated.alwaysOnTop).toBe(true)
    expect(original.theme).toBe('system')
    expect(original.pageZoom).toBe(1)
    expect(original.alwaysOnTop).toBe(false)
  })
})

describe('Localization', () => {
  it('keeps identical key coverage across all 10 locales and interpolates parameters', () => {
    const expectedKeys = flattenKeys(LOCALE_RESOURCES.en as unknown as Record<string, unknown>)
    for (const locale of APP_LOCALES) {
      const actualKeys = flattenKeys(LOCALE_RESOURCES[locale] as unknown as Record<string, unknown>)
      expect(actualKeys).toEqual(expectedKeys)
    }

    expect(translate('en', 'settings.version', { version: '1.6.0' })).toBe('Version 1.6.0')
    expect(translate('tr', 'settings.downloading', { percent: 42 })).toBe(
      'Güncelleme indiriliyor... %42',
    )
    expect(resolveInitialLocale('tr-TR')).toBe('tr')
    expect(resolveInitialLocale('xx-YY')).toBe('en')
  })
})

describe('Formatters', () => {
  it('formats dates in 24-hour and 12-hour modes', () => {
    const date = new Date(2026, 4, 15, 14, 5, 0).toISOString()
    expect(formatDate(date, '24-hour')).toBe('15.05.2026 14:05')
    expect(formatDate(date, '12-hour')).toBe('15.05.2026 02:05 PM')
  })
})

describe('Tray icon bar layout helpers', () => {
  it('borrows weight from the heaviest bar, honors insertIndex order, and uses 1% remainder', () => {
    const bars = { Codex: 99, Claude: 1 }
    const updated = addBarProvider(bars, 'Antigravity', 1)
    expect(updated).toEqual({ Codex: 50, Antigravity: 49, Claude: 1 })
    expect(Object.keys(updated)).toEqual(['Codex', 'Antigravity', 'Claude'])
    expect(Object.values(updated).reduce((sum, w) => sum + w, 0)).toBe(100)

    const withRemainder = addBarProvider({ Codex: 99 }, 'Claude', 0)
    expect(withRemainder).toEqual({ Claude: 50, Codex: 50 })
    expect(Object.keys(withRemainder)).toEqual(['Claude', 'Codex'])

    const withFreeSpace = addBarProvider({ Codex: 40, Claude: 30 }, 'Antigravity', 0)
    expect(withFreeSpace).toEqual({ Antigravity: 30, Codex: 40, Claude: 30 })
    expect(Object.keys(withFreeSpace)).toEqual(['Antigravity', 'Codex', 'Claude'])
  })

  it('computes dynamic max weight, clamps edits, reorders, and removes bars cleanly', () => {
    const bars = { Codex: 70, Claude: 20 }
    expect(maxBarWeightFor(bars, 'Claude')).toBe(30)
    expect(updateBarWeight(bars, 'Claude', 50)).toEqual({ Codex: 70, Claude: 30 })
    expect(reorderBarProviders(bars, 'Claude', 'Codex')).toEqual({ Claude: 20, Codex: 70 })
    expect(Object.keys(reorderBarProviders(bars, 'Claude', 'Codex'))).toEqual(['Claude', 'Codex'])
    expect(removeBarProvider(bars, 'Claude')).toEqual({ Codex: 70 })
  })
})
