import { APP_ID, APP_NAME } from '@shared/appInfo'
import { IpcChannel } from '@shared/ipc'
import type { NotificationLevel } from '@shared/types'
import { app, BrowserWindow, Menu, Notification } from 'electron'
import { registerIpc } from '../ipc/registerIpc'
import { Logger } from '../logging/Logger'
import { NotificationService } from '../notifications/NotificationService'
import { probeConfiguredProviderIds } from '../providers/core/CredentialProbe'
import { createProviderRegistry } from '../providers/registry'
import { SettingsStore } from '../settings/SettingsStore'
import { TelemetryService } from '../telemetry/TelemetryService'
import { resolveTooltipTheme, TrayManager } from '../tray/TrayManager'
import { UpdateService } from '../updates/UpdateService'
import { UsageAggregator } from '../usage/UsageAggregator'
import { UsageScheduler } from '../usage/UsageScheduler'
import { WindowWarmupService } from '../warmup/WindowWarmupService'
import { WindowManager } from '../window/WindowManager'
import { configureApplicationPaths } from './ApplicationPaths'
import { configureStartOnLogin, isHiddenStartupLaunch } from './Startup'
import { repairToastActivatorLaunchPaths } from './ToastActivatorRepair'

export const runApplication = (): void => {
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  app.commandLine.appendSwitch('wm-window-animations-disabled')
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-direct-composition')
  app.disableHardwareAcceleration()
  app.setName(APP_NAME)
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)

  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? APP_ID : APP_NAME)
  }

  const paths = configureApplicationPaths()
  const windowManager = new WindowManager(paths.dataRoot)
  const telemetry = new TelemetryService(paths.dataRoot)
  const hasSingleInstanceLock = app.requestSingleInstanceLock()

  let activeLogger: Logger | null = null
  let activeTray: TrayManager | null = null
  let activeScheduler: UsageScheduler | null = null
  const fallbackNotifications = new Set<Notification>()

  const dismissToast = (notification: Notification): void => {
    try {
      notification.close()
    } catch (error) {
      activeLogger?.warn('Application', 'Notification could not be dismissed.', error)
    }
  }

  const emitNativeNotification = (level: NotificationLevel, message: string): void => {
    try {
      if (activeTray?.showNotification(level, message)) return
      const notification = new Notification({ body: message, silent: false })
      notification.on('click', () => dismissToast(notification))
      fallbackNotifications.add(notification)
      notification.show()
    } catch (error) {
      activeLogger?.error('Application', 'Native notification could not be shown.', error)
    }
  }

  const openApplicationWindow = async (startHidden = false): Promise<void> => {
    const settingsStore = new SettingsStore(paths.dataRoot, probeConfiguredProviderIds)
    await settingsStore.initialize()
    const settings = await settingsStore.loadSettings()
    configureStartOnLogin(app, process.platform, settings.startOnStartup)

    const logger = new Logger(paths.logsRoot, settings.logLevel)
    activeLogger = logger

    if (process.platform === 'win32') {
      logger.info('Application', 'Native toast support checked.', {
        supported: Notification.isSupported(),
      })
      if (!app.isPackaged) void repairToastActivatorLaunchPaths(logger)
    }

    void telemetry
      .trackStartup({
        appName: 'SessionLens',
        enabled: settings.telemetryEnabled,
        version: app.getVersion(),
        platform: process.platform,
        locale: settings.uiLanguage,
      })
      .catch((error: unknown) => {
        logger.warn('TelemetryService', 'Startup telemetry could not be sent.', error)
      })

    const updater = new UpdateService(logger)
    updater.applySettings(settings)

    const window = await windowManager.createWindow(
      logger,
      !startHidden,
      settings.startMinimized,
      resolveTooltipTheme(settings.theme),
    )
    window.setAlwaysOnTop(settings.alwaysOnTop)

    activeTray?.dispose()
    const tray = new TrayManager(
      window,
      startHidden ? { ...settings, showTrayIcon: true } : settings,
      logger,
    )
    activeTray = tray

    const providers = createProviderRegistry()
    const aggregator = new UsageAggregator(providers, logger)
    const notifications = new NotificationService(logger)
    const warmup = new WindowWarmupService(providers, logger)

    activeScheduler?.stop()
    const scheduler = new UsageScheduler(
      settingsStore,
      aggregator,
      tray,
      notifications,
      logger,
      emitNativeNotification,
      (event) => {
        if (!window.isDestroyed()) window.webContents.send(IpcChannel.UsageSnapshotChanged, event)
      },
      warmup,
    )
    activeScheduler = scheduler
    tray.setRefreshHandler(() => scheduler.requestManualRefresh())

    window.on('close', (event) => {
      if (!tray.shouldMinimizeOnClose()) return
      event.preventDefault()
      window.hide()
    })

    registerIpc(window, { settingsStore, tray, updater, logger, usage: scheduler })

    void scheduler.start().catch((error: unknown) => {
      logger.error('Application', 'Usage refresh loop failed.', error)
    })

    if (startHidden) {
      logger.info('Application', 'Session Lens started hidden in the system tray.')
    }

    logger.info('Application', 'Session Lens desktop started.', {
      version: app.getVersion(),
      platform: process.platform,
    })

    if (settings.autoUpdate && app.isPackaged) {
      void updater.checkForUpdates().catch((error: unknown) => {
        logger.warn('Application', 'Startup update check failed.', error)
      })
    }
  }

  process.on('uncaughtException', (error) =>
    activeLogger?.error('Application', 'Uncaught exception.', error),
  )
  process.on('unhandledRejection', (error) =>
    activeLogger?.error('Application', 'Unhandled rejection.', error),
  )

  if (!hasSingleInstanceLock) {
    app.quit()
    return
  }

  app.on('second-instance', (_event, argv) => {
    const window = windowManager.getMainWindow()
    if (!window) return
    if (isHiddenStartupLaunch(argv)) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  })

  void app
    .whenReady()
    .then(async () => {
      await openApplicationWindow(isHiddenStartupLaunch(process.argv))
      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
          void openApplicationWindow().catch((error: unknown) => {
            activeLogger?.error('Application', 'Application window could not be reopened.', error)
          })
        }
      })
    })
    .catch((error: unknown) => {
      activeLogger?.error('Application', 'Application initialization failed.', error)
      app.quit()
    })

  app.on('before-quit', () => {
    activeScheduler?.stop()
    activeTray?.prepareToQuit()
    for (const notification of fallbackNotifications) dismissToast(notification)
    fallbackNotifications.clear()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
