import { APP_AUTHOR_URL } from '@shared/appInfo'
import { LOG_LEVELS } from '@shared/constants'
import { IpcChannel } from '@shared/ipc'
import { PROVIDER_CATALOG } from '@shared/providers'
import type { LogLevel, RendererLogEntry, UpdateStateEvent } from '@shared/types'
import { app, type BrowserWindow, ipcMain, shell, type WebContents } from 'electron'
import { configureStartOnLogin } from '../app/Startup'
import type { Logger } from '../logging/Logger'
import { settingsPatchSchema } from '../settings/SettingsSchema'
import type { SettingsStore } from '../settings/SettingsStore'
import type { TrayManager } from '../tray/TrayManager'
import type { UpdateService } from '../updates/UpdateService'
import type { UsageScheduler } from '../usage/UsageScheduler'

const parseRendererLogEntry = (input: unknown): RendererLogEntry | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (typeof record.level !== 'string' || !LOG_LEVELS.includes(record.level as LogLevel)) {
    return null
  }
  if (typeof record.module !== 'string' || typeof record.message !== 'string') return null
  const module = record.module.trim()
  const message = record.message.trim()
  if (
    module.length === 0 ||
    module.length > 100 ||
    message.length === 0 ||
    message.length > 1_000
  ) {
    return null
  }
  if (record.details !== undefined) {
    if (typeof record.details !== 'string' || record.details.length > 8_000) return null
    return { level: record.level as LogLevel, module, message, details: record.details }
  }
  return { level: record.level as LogLevel, module, message }
}

const TRUSTED_EXTERNAL_ORIGINS = new Set(['https://github.com', APP_AUTHOR_URL])

export interface IpcServices {
  settingsStore: SettingsStore
  tray: TrayManager
  updater: UpdateService
  logger: Logger
  usage: UsageScheduler
}

export const removeIpcHandlers = (): void => {
  for (const channel of Object.values(IpcChannel)) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.removeAllListeners(IpcChannel.LogWrite)
}

export const attachWindowIpcEvents = (window: BrowserWindow): void => {
  const sendMaximized = (maximized: boolean): void => {
    if (!window.isDestroyed()) window.webContents.send(IpcChannel.WindowMaximizedChanged, maximized)
  }
  window.on('maximize', () => sendMaximized(true))
  window.on('unmaximize', () => sendMaximized(false))
}

export const registerIpc = (
  windowTarget: BrowserWindow | (() => BrowserWindow | null),
  services: IpcServices,
): void => {
  removeIpcHandlers()

  const getWindow = typeof windowTarget === 'function' ? windowTarget : () => windowTarget

  const assertSender = (sender: WebContents): BrowserWindow => {
    const window = getWindow()
    if (!window || window.isDestroyed() || sender.id !== window.webContents.id) {
      throw new Error('Untrusted IPC sender.')
    }
    return window
  }

  const send = <T>(channel: IpcChannel, payload: T): void => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload)
  }

  services.updater.initialize((event: UpdateStateEvent) => send(IpcChannel.UpdateState, event))
  if (typeof windowTarget !== 'function') attachWindowIpcEvents(windowTarget)

  ipcMain.handle(IpcChannel.AppBootstrap, async (event) => {
    const window = assertSender(event.sender)
    const settings = await services.settingsStore.loadSettings()
    window.setAlwaysOnTop(settings.alwaysOnTop)
    window.webContents.setZoomFactor(settings.pageZoom)

    const updateState = services.updater.getState()
    if (updateState.state !== 'idle') {
      send(IpcChannel.UpdateState, updateState)
    }

    const environmentApiKeys: Record<string, string> = {}
    for (const descriptor of PROVIDER_CATALOG) {
      if (descriptor.credentialEnvVar && process.env[descriptor.credentialEnvVar]) {
        environmentApiKeys[descriptor.credentialEnvVar] =
          process.env[descriptor.credentialEnvVar] ?? ''
      }
    }

    return {
      settings,
      platform: process.platform,
      version: app.getVersion(),
      environmentApiKeys,
    }
  })

  ipcMain.handle(IpcChannel.SettingsSave, async (event, input: unknown) => {
    const window = assertSender(event.sender)
    const patch = settingsPatchSchema.parse(input)
    if (process.platform === 'win32' && patch.startOnStartup === true) {
      patch.showTrayIcon = true
    }
    const savedSettings = await services.settingsStore.updateSettings(patch)
    if (patch.startOnStartup !== undefined) {
      configureStartOnLogin(app, process.platform, savedSettings.startOnStartup)
    }
    if (!window.isDestroyed()) {
      window.setAlwaysOnTop(savedSettings.alwaysOnTop)
      window.webContents.setZoomFactor(savedSettings.pageZoom)
    }
    services.tray.applySettings(savedSettings)
    services.tray.setTooltipScale(savedSettings.visual.scale)
    services.logger.setLevel(savedSettings.logLevel)
    services.updater.applySettings(savedSettings)
    if (patch.providers !== undefined || patch.visual?.iconLayout !== undefined) {
      services.usage.requestManualRefresh()
    } else if (patch.refresh !== undefined) {
      services.usage.reschedule()
    }
    return savedSettings
  })

  ipcMain.handle(IpcChannel.WindowAlwaysOnTop, (event, enabled: unknown) => {
    const window = assertSender(event.sender)
    if (typeof enabled !== 'boolean') throw new Error('Invalid window preference.')
    window.setAlwaysOnTop(enabled)
  })

  ipcMain.handle(IpcChannel.WindowMinimize, (event) => {
    const window = assertSender(event.sender)
    window.minimize()
  })

  ipcMain.handle(IpcChannel.WindowToggleMaximize, (event) => {
    const window = assertSender(event.sender)
    if (window.isMaximized()) {
      window.unmaximize()
      return false
    }
    window.maximize()
    return true
  })

  ipcMain.handle(IpcChannel.WindowClose, (event) => {
    const window = assertSender(event.sender)
    window.close()
  })

  ipcMain.handle(IpcChannel.WindowIsMaximized, (event) => {
    const window = assertSender(event.sender)
    return window.isMaximized()
  })

  ipcMain.handle(IpcChannel.ThemeSet, (event, theme: unknown) => {
    const window = assertSender(event.sender)
    if (theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme.')
    services.tray.setResolvedTheme(theme)
    window.setBackgroundColor(theme === 'dark' ? '#141416' : '#f8f8fa')
    if (process.platform === 'darwin') {
      window.setTitleBarOverlay({
        color: theme === 'dark' ? '#18181b' : '#f2f2f5',
        symbolColor: theme === 'dark' ? '#ffffff99' : '#00000099',
        height: 42,
      })
    }
  })

  ipcMain.handle(IpcChannel.ShellOpenExternal, async (event, input: unknown) => {
    assertSender(event.sender)
    if (typeof input !== 'string') throw new Error('Invalid external URL.')
    const url = new URL(input)
    if (!TRUSTED_EXTERNAL_ORIGINS.has(url.origin)) throw new Error('This URL is not allowed.')
    await shell.openExternal(url.toString())
  })

  ipcMain.handle(IpcChannel.LogsOpenDirectory, async (event) => {
    assertSender(event.sender)
    const error = await shell.openPath(services.logger.getLogsDirectory())
    if (error) throw new Error(error)
  })

  ipcMain.on(IpcChannel.LogWrite, (event, input: unknown) => {
    assertSender(event.sender)
    const entry = parseRendererLogEntry(input)
    if (entry) services.logger.writeRenderer(entry)
  })

  ipcMain.handle(IpcChannel.UpdatesCheck, async (event) => {
    assertSender(event.sender)
    await services.updater.checkForUpdates()
  })

  ipcMain.handle(IpcChannel.UpdatesInstall, async (event) => {
    assertSender(event.sender)
    await services.updater.quitAndInstall()
  })

  ipcMain.handle(IpcChannel.NotificationTest, async (event) => {
    assertSender(event.sender)
    await services.usage.sendTestNotification()
  })

  ipcMain.handle(IpcChannel.UsageRefreshRequest, (event) => {
    assertSender(event.sender)
    services.usage.requestManualRefresh()
  })

  ipcMain.handle(IpcChannel.UsageSnapshot, (event) => {
    assertSender(event.sender)
    return services.usage.getSnapshot()
  })
}
