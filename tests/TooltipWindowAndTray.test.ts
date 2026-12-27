import type { TooltipCard } from '@shared/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  class MockWebContents {
    public executeJavaScript = vi.fn(async (_script: string) => ({ width: 280, height: 140 }))
    public setBackgroundThrottling = vi.fn()
    public send = vi.fn()
    private readonly listeners = new Map<string, Array<(...args: unknown[]) => void>>()
    public on(event: string, listener: (...args: unknown[]) => void): void {
      const list = this.listeners.get(event) ?? []
      list.push(listener)
      this.listeners.set(event, list)
    }
  }

  class MockBrowserWindow {
    public readonly webContents = new MockWebContents()
    private destroyed = false
    private visible = false
    public setAlwaysOnTop = vi.fn()
    public setIgnoreMouseEvents = vi.fn()
    public setBounds = vi.fn()
    public moveTop = vi.fn()
    public loadFile = vi.fn(async () => undefined)
    public loadURL = vi.fn(async () => undefined)
    public showInactive = vi.fn(() => {
      this.visible = true
    })
    public hide = vi.fn(() => {
      this.visible = false
    })
    public destroy = vi.fn(() => {
      this.destroyed = true
      this.visible = false
    })
    public isDestroyed = (): boolean => this.destroyed
    public isVisible = (): boolean => this.visible
    public isMinimized = (): boolean => false
    public restore = vi.fn()
    public show = vi.fn()
    public focus = vi.fn()

    public constructor(_options?: unknown) {
      state.createdWindows.push(this)
    }
  }

  class MockTray {
    private readonly listeners = new Map<string, Array<() => void>>()
    public setContextMenu = vi.fn()
    public setImage = vi.fn()
    public destroy = vi.fn()
    public getBounds = vi.fn(() => ({ x: 1800, y: 1040, width: 24, height: 24 }))

    public constructor(_image?: unknown) {
      state.createdTrays.push(this)
    }

    public on(event: string, listener: () => void): void {
      const list = this.listeners.get(event) ?? []
      list.push(listener)
      this.listeners.set(event, list)
    }

    public emit(event: string): void {
      for (const listener of this.listeners.get(event) ?? []) listener()
    }
  }

  const state = {
    createdWindows: [] as MockBrowserWindow[],
    createdTrays: [] as MockTray[],
    lastMenuTemplate: [] as Array<{ label?: string; role?: string; click?: () => void }>,
    nativeThemeListeners: new Set<() => void>(),
    shouldUseDarkColors: true,
  }

  const nativeTheme = {
    get shouldUseDarkColors(): boolean {
      return state.shouldUseDarkColors
    },
    on: vi.fn((event: string, listener: () => void) => {
      if (event === 'updated') state.nativeThemeListeners.add(listener)
    }),
    off: vi.fn((event: string, listener: () => void) => {
      if (event === 'updated') state.nativeThemeListeners.delete(listener)
    }),
    emitUpdated: (): void => {
      for (const listener of state.nativeThemeListeners) listener()
    },
  }

  return { MockBrowserWindow, MockTray, nativeTheme, state }
})

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => 'C:/app',
  },
  BrowserWindow: mocks.MockBrowserWindow,
  Tray: mocks.MockTray,
  Menu: {
    buildFromTemplate: vi.fn(
      (template: Array<{ label?: string; role?: string; click?: () => void }>) => {
        mocks.state.lastMenuTemplate = template
        return template
      },
    ),
  },
  Notification: vi.fn(),
  nativeImage: {
    createFromPath: vi.fn(() => ({
      isEmpty: () => false,
      resize: () => ({ resized: true }),
    })),
    createFromBuffer: vi.fn((buffer: Buffer) => ({ buffer })),
  },
  nativeTheme: mocks.nativeTheme,
  screen: {
    getDisplayNearestPoint: vi.fn(() => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    })),
    getPrimaryDisplay: vi.fn(() => ({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    })),
  },
}))

import type { BrowserWindow } from 'electron'
import type { AppLogger } from '../src/main/logging/Logger'
import { resolveTooltipSide, resolveTooltipTheme, TrayManager } from '../src/main/tray/TrayManager'

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

const sampleCard = (percent: number): TooltipCard => ({
  title: 'Antigravity',
  plan: 'Pro',
  metrics: [{ label: 'Session', percent, detail: '4h 10m', sub: 'Gemini' }],
  lines: [],
  icon: 'antigravity',
})

const flushAsync = async (): Promise<void> => {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  mocks.state.createdWindows.length = 0
  mocks.state.createdTrays.length = 0
  mocks.state.lastMenuTemplate = []
  mocks.state.nativeThemeListeners.clear()
  mocks.state.shouldUseDarkColors = true
})

describe('resolveTooltipSide and resolveTooltipTheme', () => {
  it('honors explicit positions and maps auto to platform defaults', () => {
    expect(resolveTooltipSide('above', 'darwin', '')).toBe('above')
    expect(resolveTooltipSide('below', 'win32', '')).toBe('below')
    expect(resolveTooltipSide('auto', 'win32', '')).toBe('above')
    expect(resolveTooltipSide('auto', 'darwin', '')).toBe('below')
    expect(resolveTooltipSide('auto', 'linux', 'ubuntu:GNOME')).toBe('below')
    expect(resolveTooltipSide('auto', 'linux', 'KDE')).toBe('above')
  })

  it('resolves explicit and system tooltip themes', () => {
    expect(resolveTooltipTheme('light', true)).toBe('light')
    expect(resolveTooltipTheme('dark', false)).toBe('dark')
    expect(resolveTooltipTheme('system', true)).toBe('dark')
    expect(resolveTooltipTheme('system', false)).toBe('light')
  })
})

describe('TrayManager and live TooltipWindow refresh', () => {
  it('live-updates an already visible tooltip when new usage data arrives on refresh', async () => {
    const mainWindow = new mocks.MockBrowserWindow() as unknown as BrowserWindow
    const manager = new TrayManager(
      mainWindow,
      {
        showTrayIcon: true,
        minimizeToTrayOnClose: true,
        visual: { scale: 110, position: 'auto', iconLayout: { mode: 'auto', bars: {} } },
      },
      createLogger(),
      'win32',
    )

    const tray = mocks.state.createdTrays[0]
    const tooltip = mocks.state.createdWindows[1]
    expect(tray).toBeDefined()
    expect(tooltip).toBeDefined()
    if (!tray || !tooltip) return

    manager.setTooltip([sampleCard(25)], 110)
    tray.emit('mouse-enter')
    await flushAsync()

    expect(tooltip.isVisible()).toBe(true)
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(1)
    expect(tooltip.webContents.executeJavaScript.mock.calls[0]?.[0]).toContain('"percent":25')
    expect(tooltip.webContents.executeJavaScript.mock.calls[0]?.[0]).toContain('"maxWidth":1904')
    expect(tooltip.webContents.executeJavaScript.mock.calls[0]?.[0]).toContain('"maxHeight":1024')

    tooltip.webContents.executeJavaScript.mockResolvedValueOnce({ width: 310, height: 190 })
    manager.setTooltip([sampleCard(68)], 110)
    await flushAsync()

    expect(tooltip.isVisible()).toBe(true)
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(2)
    expect(tooltip.webContents.executeJavaScript.mock.calls[1]?.[0]).toContain('"percent":68')
    expect(tooltip.setBounds).toHaveBeenLastCalledWith(
      expect.objectContaining({ width: 310, height: 190 }),
    )

    manager.setTooltipScale(130)
    await flushAsync()
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(3)
    expect(tooltip.webContents.executeJavaScript.mock.calls[2]?.[0]).toContain('"scale":130')

    tray.emit('mouse-leave')
    expect(tooltip.isVisible()).toBe(false)

    manager.setTooltip([sampleCard(75)], 130)
    await flushAsync()
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(3)
  })

  it('exposes the Usage menu entry on Linux and hides tooltip when cards become empty', async () => {
    const mainWindow = new mocks.MockBrowserWindow() as unknown as BrowserWindow
    const manager = new TrayManager(
      mainWindow,
      { showTrayIcon: true, minimizeToTrayOnClose: true },
      createLogger(),
      'linux',
      'GNOME',
    )

    expect(mocks.state.lastMenuTemplate.some((item) => item.label === 'Usage (double-click)')).toBe(
      true,
    )

    const tray = mocks.state.createdTrays[0]
    const tooltip = mocks.state.createdWindows[1]
    if (!tray || !tooltip) return

    manager.setTooltip([sampleCard(40)], 110)
    tray.emit('click')
    await flushAsync()
    expect(tooltip.isVisible()).toBe(true)

    manager.setTooltip([], 110)
    expect(tooltip.isVisible()).toBe(false)
  })

  it('uses light tooltip theme in light mode and live-updates on theme changes', async () => {
    const mainWindow = new mocks.MockBrowserWindow() as unknown as BrowserWindow
    const manager = new TrayManager(
      mainWindow,
      {
        showTrayIcon: true,
        minimizeToTrayOnClose: true,
        theme: 'light',
      },
      createLogger(),
      'win32',
    )

    const tray = mocks.state.createdTrays[0]
    const tooltip = mocks.state.createdWindows[1]
    if (!tray || !tooltip) return

    manager.setTooltip([sampleCard(35)], 110)
    tray.emit('mouse-enter')
    await flushAsync()

    expect(tooltip.isVisible()).toBe(true)
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(1)
    expect(tooltip.webContents.executeJavaScript.mock.calls[0]?.[0]).toContain('"theme":"light"')

    manager.applySettings({
      showTrayIcon: true,
      minimizeToTrayOnClose: true,
      theme: 'system',
    })
    await flushAsync()
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(2)
    expect(tooltip.webContents.executeJavaScript.mock.calls[1]?.[0]).toContain('"theme":"dark"')

    mocks.state.shouldUseDarkColors = false
    mocks.nativeTheme.emitUpdated()
    await flushAsync()
    expect(tooltip.webContents.executeJavaScript).toHaveBeenCalledTimes(3)
    expect(tooltip.webContents.executeJavaScript.mock.calls[2]?.[0]).toContain('"theme":"light"')

    manager.dispose()
    expect(mocks.state.nativeThemeListeners.size).toBe(0)
  })

  it('attaches Windows native tooltip suppression on win32 and disposes it before tray destruction', () => {
    const mainWindow = new mocks.MockBrowserWindow() as unknown as BrowserWindow
    const order: string[] = []
    const disposeSuppression = vi.fn(() => {
      order.push('disposeSuppression')
    })
    const suppressNativeTooltip = vi.fn(() => ({ dispose: disposeSuppression }))

    const winManager = new TrayManager(
      mainWindow,
      { showTrayIcon: true, minimizeToTrayOnClose: true },
      createLogger(),
      'win32',
      '',
      suppressNativeTooltip,
    )
    const tray = mocks.state.createdTrays[0]
    expect(tray).toBeDefined()
    expect(suppressNativeTooltip).toHaveBeenCalledTimes(1)
    tray?.destroy.mockImplementation(() => {
      order.push('destroyTray')
    })

    winManager.dispose()
    expect(order).toEqual(['disposeSuppression', 'destroyTray'])

    suppressNativeTooltip.mockClear()
    const linuxManager = new TrayManager(
      mainWindow,
      { showTrayIcon: true, minimizeToTrayOnClose: true },
      createLogger(),
      'linux',
      'GNOME',
      suppressNativeTooltip,
    )
    expect(suppressNativeTooltip).not.toHaveBeenCalled()
    linuxManager.dispose()
  })
})
