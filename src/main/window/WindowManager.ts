import { renameSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_NAME } from '@shared/appInfo'
import type { ResolvedTheme } from '@shared/types'
import { app, BrowserWindow, screen } from 'electron'
import type { AppLogger } from '../logging/Logger'
import { isTrustedRendererNavigation } from './NavigationPolicy'
import {
  fitWindowBoundsToDisplays,
  type PersistedWindowState,
  parsePersistedWindowState,
} from './WindowState'

const REVEAL_WINDOW_FALLBACK_MS = 250
const STATE_SAVE_DEBOUNCE_MS = 250
const HEALTH_CHECK_DELAY_MS = 1_000

export class WindowManager {
  private mainWindow: BrowserWindow | null = null
  private readonly rendererPath = join(__dirname, '../renderer/index.html')
  private readonly statePath: string
  private state: PersistedWindowState | null = null
  private stateSaveTimer: ReturnType<typeof setTimeout> | null = null
  private revealFallbackTimer: ReturnType<typeof setTimeout> | null = null
  private healthCheckTimer: ReturnType<typeof setTimeout> | null = null
  private logger: AppLogger | null = null

  public constructor(dataRoot: string) {
    this.statePath = join(dataRoot, 'window-state.json')
  }

  public getMainWindow(): BrowserWindow | null {
    return this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : null
  }

  public async createWindow(
    logger: AppLogger,
    showOnReady = true,
    startMinimized = false,
    theme: ResolvedTheme = 'dark',
  ): Promise<BrowserWindow> {
    this.logger = logger
    const storedState = await this.loadWindowState()
    const restoredBounds = storedState
      ? fitWindowBoundsToDisplays(
          storedState.bounds,
          screen.getAllDisplays().map((display) => display.workArea),
        )
      : null

    const window = new BrowserWindow({
      ...(restoredBounds ?? { width: 1180, height: 760 }),
      minWidth: 450,
      minHeight: 300,
      show: false,
      backgroundColor: theme === 'dark' ? '#141416' : '#f8f8fa',
      title: APP_NAME,
      ...(process.platform === 'darwin'
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: {
              color: theme === 'dark' ? '#18181b' : '#f2f2f5',
              symbolColor: theme === 'dark' ? '#ffffff99' : '#00000099',
              height: 42,
            },
          }
        : { frame: false }),
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        webgl: false,
        enableWebSQL: false,
        v8CacheOptions: 'none',
        backgroundThrottling: true,
        devTools: !app.isPackaged,
      },
    })

    this.mainWindow = window
    this.state = {
      revision: 1,
      bounds: restoredBounds ?? window.getBounds(),
      maximized: storedState?.maximized ?? false,
      fullScreen: storedState?.fullScreen ?? false,
    }

    this.configureDiagnostics(window, logger)
    this.configureSecurity(window)
    this.configureStatePersistence(window)

    const shouldShowOnReady = showOnReady && !startMinimized
    const revealWindow = (): void => {
      if (window.isDestroyed() || window.isVisible()) return
      if (shouldShowOnReady) window.show()
    }
    const applyStoredDisplayMode = (): void => {
      if (storedState?.fullScreen) window.setFullScreen(true)
      else if (storedState?.maximized) window.maximize()
    }

    if (shouldShowOnReady) {
      window.once('ready-to-show', () => {
        applyStoredDisplayMode()
        revealWindow()
      })
    } else {
      if (storedState?.fullScreen || storedState?.maximized) {
        window.once('show', () => {
          if (!window.isDestroyed()) applyStoredDisplayMode()
        })
      }
      window.once('ready-to-show', revealWindow)
    }

    window.webContents.on('did-finish-load', () => {
      if (this.revealFallbackTimer) clearTimeout(this.revealFallbackTimer)
      this.revealFallbackTimer = setTimeout(() => {
        this.revealFallbackTimer = null
        revealWindow()
      }, REVEAL_WINDOW_FALLBACK_MS)
    })
    window.once('closed', () => {
      if (this.stateSaveTimer) clearTimeout(this.stateSaveTimer)
      this.stateSaveTimer = null
      if (this.revealFallbackTimer) clearTimeout(this.revealFallbackTimer)
      this.revealFallbackTimer = null
      if (this.healthCheckTimer) clearTimeout(this.healthCheckTimer)
      this.healthCheckTimer = null
      if (this.mainWindow === window) this.mainWindow = null
    })

    await this.loadRenderer(window)
    return window
  }

  private async loadWindowState(): Promise<PersistedWindowState | null> {
    try {
      return parsePersistedWindowState(
        JSON.parse(await readFile(this.statePath, 'utf8')) as unknown,
      )
    } catch {
      return null
    }
  }

  private configureStatePersistence(window: BrowserWindow): void {
    const schedule = (): void => this.scheduleStateSave(window)
    window.on('move', schedule)
    window.on('resize', schedule)
    window.on('maximize', schedule)
    window.on('unmaximize', schedule)
    window.on('enter-full-screen', schedule)
    window.on('leave-full-screen', schedule)
    window.on('close', () => {
      if (this.stateSaveTimer) clearTimeout(this.stateSaveTimer)
      this.stateSaveTimer = null
      this.captureWindowState(window)
      this.persistWindowState()
    })
  }

  private scheduleStateSave(window: BrowserWindow): void {
    this.captureWindowState(window)
    if (this.stateSaveTimer) clearTimeout(this.stateSaveTimer)
    this.stateSaveTimer = setTimeout(() => {
      this.stateSaveTimer = null
      this.captureWindowState(window)
      this.persistWindowState()
    }, STATE_SAVE_DEBOUNCE_MS)
  }

  private captureWindowState(window: BrowserWindow): void {
    if (window.isDestroyed()) return
    const maximized = window.isMaximized()
    const fullScreen = window.isFullScreen()
    const bounds =
      maximized || fullScreen
        ? (this.state?.bounds ?? window.getNormalBounds())
        : window.getBounds()
    this.state = { revision: 1, bounds, maximized, fullScreen }
  }

  private persistWindowState(): void {
    if (!this.state) return
    const temporaryPath = `${this.statePath}.tmp`
    try {
      writeFileSync(temporaryPath, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8')
      renameSync(temporaryPath, this.statePath)
    } catch (error) {
      this.logger?.warn('WindowManager', 'Window state could not be persisted.', error)
    }
  }

  private configureDiagnostics(window: BrowserWindow, logger: AppLogger): void {
    window.webContents.on(
      'did-fail-load',
      (_event, errorCode, errorDescription, validatedUrl, isMainFrame) => {
        if (!isMainFrame) return
        logger.error('WindowManager', 'Renderer document failed to load.', {
          errorCode,
          errorDescription,
          validatedUrl,
        })
      },
    )
    window.webContents.on('preload-error', (_event, preloadPath, error) => {
      logger.error('WindowManager', 'Renderer preload failed.', { preloadPath, error })
    })
    window.webContents.on('render-process-gone', (_event, details) => {
      logger.error('WindowManager', 'Renderer process exited unexpectedly.', details)
    })
    window.webContents.on('console-message', (details) => {
      if (details.level !== 'error') return
      logger.error('RendererConsole', details.message, {
        source: details.sourceId,
        line: details.lineNumber,
      })
    })
    window.webContents.on('did-finish-load', () => {
      if (this.healthCheckTimer) clearTimeout(this.healthCheckTimer)
      this.healthCheckTimer = setTimeout(() => {
        this.healthCheckTimer = null
        void this.verifyRendererMounted(window, logger)
      }, HEALTH_CHECK_DELAY_MS)
    })
  }

  private async verifyRendererMounted(window: BrowserWindow, logger: AppLogger): Promise<void> {
    if (window.isDestroyed()) return
    try {
      const childCount = await window.webContents.executeJavaScript(
        "document.getElementById('root')?.childElementCount ?? 0",
        true,
      )
      if (childCount === 0) {
        logger.error('WindowManager', 'Renderer finished loading without mounting the application.')
      }
    } catch (error) {
      logger.error('WindowManager', 'Renderer health check failed.', error)
    }
  }

  private async loadRenderer(window: BrowserWindow): Promise<void> {
    const developmentUrl = process.env.VITE_DEV_SERVER_URL
    if (developmentUrl) await window.loadURL(developmentUrl)
    else await window.loadFile(this.rendererPath)
  }

  private configureSecurity(window: BrowserWindow): void {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, url) => {
      if (!isTrustedRendererNavigation(url, this.rendererPath, process.env.VITE_DEV_SERVER_URL)) {
        event.preventDefault()
      }
    })
  }
}
