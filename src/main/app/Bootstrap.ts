import { setFlagsFromString } from 'node:v8'
import { APP_ID, APP_NAME } from '@shared/appInfo'
import { IpcChannel } from '@shared/ipc'
import type { NotificationLevel } from '@shared/types'
import { app, type BrowserWindow, Menu, Notification } from 'electron'
import { attachWindowIpcEvents, registerIpc } from '../ipc/registerIpc'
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
import { MemoryTrimmer } from './MemoryTrimmer'
import { configureStartOnLogin, isHiddenStartupLaunch } from './Startup'
import { repairToastActivatorLaunchPaths } from './ToastActivatorRepair'

const DISABLED_CHROMIUM_FEATURES = [
  'AutofillServerCommunication',
  'BackForwardCache',
  'CalculateNativeWinOcclusion',
  'CertificateTransparencyComponentUpdater',
  'InterestFeedContentSuggestions',
  'MediaRouter',
  'OptimizationHints',
  'SpareRendererForSitePerProcess',
  'Translate',
].join(',')

export const runApplication = (): void => {
  try {
    setFlagsFromString('--optimize-for-size --max-semi-space-size=2')
  } catch {
    // Ignore unsupported V8 flags on non-standard runtimes.
  }

  app.commandLine.appendSwitch('wm-window-animations-disabled')
  app.commandLine.appendSwitch('disable-gpu')
  app.commandLine.appendSwitch('disable-direct-composition')
  app.commandLine.appendSwitch('disable-http-cache')
  app.commandLine.appendSwitch('disable-background-networking')
  app.commandLine.appendSwitch('disable-extensions')
  app.commandLine.appendSwitch('disable-component-extensions-with-background-pages')
  app.commandLine.appendSwitch('disable-default-apps')
  app.commandLine.appendSwitch('disable-sync')
  app.commandLine.appendSwitch('disable-translate')
  app.commandLine.appendSwitch('disable-speech-api')
  app.commandLine.appendSwitch('disable-features', DISABLED_CHROMIUM_FEATURES)
  app.commandLine.appendSwitch('disk-cache-size', '1')
  app.commandLine.appendSwitch('media-cache-size', '1')
  app.commandLine.appendSwitch('renderer-process-limit', '2')
  app.commandLine.appendSwitch(
    'js-flags',
    '--max-old-space-size=96 --max-semi-space-size=2 --optimize-for-size',
  )
  if (process.platform !== 'darwin') {
    app.commandLine.appendSwitch('in-process-gpu')
  }
  app.disableHardwareAcceleration()
  app.setName(APP_NAME)
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null)

  if (process.platform === 'win32') {
    app.setAppUserModelId(app.isPackaged ? APP_ID : APP_NAME)
  }

  const paths = configureApplicationPaths()
  const windowManager = new WindowManager(paths.dataRoot)
  const telemetry = new TelemetryService(paths.dataRoot)
  const memoryTrimmer = new MemoryTrimmer()
  const hasSingleInstanceLock = app.requestSingleInstanceLock()

  let activeSettingsStore: SettingsStore | null = null
  let activeLogger: Logger | null = null
  let activeTray: TrayManager | null = null
  let activeScheduler: UsageScheduler | null = null
  let pendingWindowCreation: Promise<BrowserWindow> | null = null
  let quitting = false
  const fallbackNotifications = new Set<Notification>()

  const dismissToast = (notification: Notification): void => {
    fallbackNotifications.delete(notification)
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
      notification.once('close', () => {
        fallbackNotifications.delete(notification)
      })
      notification.once('failed', () => {
        fallbackNotifications.delete(notification)
      })
      fallbackNotifications.add(notification)
      notification.show()
    } catch (error) {
      activeLogger?.error('Application', 'Native notification could not be shown.', error)
    }
  }

  const focusWindow = (window: BrowserWindow, openSettings: boolean): void => {
    if (window.isDestroyed()) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
    if (openSettings) window.webContents.send(IpcChannel.SettingsOpenRequested)
  }

  const ensureMainWindow = async (openSettings = false): Promise<BrowserWindow | null> => {
    memoryTrimmer.cancel()
    const existing = windowManager.getMainWindow()
    if (existing) {
      focusWindow(existing, openSettings)
      return existing
    }

    if (pendingWindowCreation) {
      const window = await pendingWindowCreation
      focusWindow(window, openSettings)
      return window
    }

    const settingsStore = activeSettingsStore
    const logger = activeLogger
    if (!settingsStore || !logger) return null

    const creation = (async (): Promise<BrowserWindow> => {
      const settings = await settingsStore.loadSettings()
      const window = await windowManager.createWindow(
        logger,
        true,
        false,
        resolveTooltipTheme(settings.theme),
      )
      window.setAlwaysOnTop(settings.alwaysOnTop)
      attachWindowIpcEvents(window)
      window.once('closed', () => {
        if (!quitting && !activeTray?.shouldMinimizeOnClose() && process.platform !== 'darwin') {
          app.quit()
          return
        }
        memoryTrimmer.schedule()
      })
      return window
    })()

    pendingWindowCreation = creation
    try {
      const window = await creation
      if (openSettings && !window.isDestroyed()) {
        window.webContents.send(IpcChannel.SettingsOpenRequested)
      }
      return window
    } finally {
      if (pendingWindowCreation === creation) pendingWindowCreation = null
    }
  }

  const initializeApplication = async (startHidden = false): Promise<void> => {
    const settingsStore = new SettingsStore(paths.dataRoot, probeConfiguredProviderIds)
    await settingsStore.initialize()
    activeSettingsStore = settingsStore
    const settings = await settingsStore.loadSettings()
    configureStartOnLogin(app, process.platform, settings.startOnStartup)

    const logger = new Logger(paths.logsRoot, settings.logLevel)
    activeLogger = logger

    if (process.platform === 'win32' && !app.isPackaged) {
      void repairToastActivatorLaunchPaths(logger)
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

    activeTray?.dispose()
    const tray = new TrayManager(
      {
        showWindow: () => {
          void ensureMainWindow(false).catch((error: unknown) => {
            logger.error('Application', 'Application window could not be opened.', error)
          })
        },
        showSettings: () => {
          void ensureMainWindow(true).catch((error: unknown) => {
            logger.error('Application', 'Application settings could not be opened.', error)
          })
        },
      },
      startHidden ? { ...settings, showTrayIcon: true } : settings,
      logger,
      process.platform,
      undefined,
      undefined,
      () => memoryTrimmer.schedule(),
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
        const window = windowManager.getMainWindow()
        if (window) window.webContents.send(IpcChannel.UsageSnapshotChanged, event)
        else memoryTrimmer.schedule()
      },
      warmup,
    )
    activeScheduler = scheduler
    tray.setRefreshHandler(() => scheduler.requestManualRefresh())

    registerIpc(() => windowManager.getMainWindow(), {
      settingsStore,
      tray,
      updater,
      logger,
      usage: scheduler,
    })

    const shouldStartHidden = (startHidden || settings.startMinimized) && tray.hasTrayIcon()
    if (!shouldStartHidden) {
      await ensureMainWindow(false)
    } else {
      logger.info('Application', 'Session Lens started hidden in the system tray.')
      memoryTrimmer.schedule()
    }

    void scheduler.start().catch((error: unknown) => {
      logger.error('Application', 'Usage refresh loop failed.', error)
    })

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
    if (isHiddenStartupLaunch(argv)) return
    void ensureMainWindow(false).catch((error: unknown) => {
      activeLogger?.error('Application', 'Application window could not be reopened.', error)
    })
  })

  void app
    .whenReady()
    .then(async () => {
      await initializeApplication(isHiddenStartupLaunch(process.argv))
      app.on('activate', () => {
        if (!windowManager.getMainWindow()) {
          void ensureMainWindow(false).catch((error: unknown) => {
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
    quitting = true
    memoryTrimmer.dispose()
    activeScheduler?.stop()
    activeTray?.prepareToQuit()
    for (const notification of fallbackNotifications) dismissToast(notification)
    fallbackNotifications.clear()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !activeTray?.hasTrayIcon()) app.quit()
  })
}
