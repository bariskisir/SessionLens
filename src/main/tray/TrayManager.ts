import { join } from 'node:path'
import { IpcChannel } from '@shared/ipc'
import type {
  AppSettings,
  NotificationLevel,
  ResolvedTheme,
  ThemeMode,
  TooltipCard,
  TooltipPosition,
} from '@shared/types'
import {
  app,
  type BrowserWindow,
  Menu,
  type NativeImage,
  Notification,
  nativeImage,
  nativeTheme,
  type Rectangle,
  screen,
  Tray,
} from 'electron'
import type { AppLogger } from '../logging/Logger'
import type { IconBar } from './IconLayout'
import { type TooltipSide, TooltipWindow } from './TooltipWindow'
import { renderTrayIconPng, TRAY_ICON_SIZE } from './TrayIconRenderer'
import {
  type NativeTooltipSuppressionHandle,
  suppressWindowsNativeTrayTooltip,
} from './WindowsTrayTooltipSuppressor'

type TraySettings = Pick<AppSettings, 'showTrayIcon' | 'minimizeToTrayOnClose'> &
  Partial<Pick<AppSettings, 'visual' | 'theme'>>

export interface TrayWindowHost {
  showWindow(): void | Promise<void>
  showSettings(): void | Promise<void>
}

const isTrayWindowHost = (target: BrowserWindow | TrayWindowHost): target is TrayWindowHost =>
  typeof (target as Partial<TrayWindowHost>).showWindow === 'function' &&
  typeof (target as Partial<TrayWindowHost>).showSettings === 'function'

const iconBarsKey = (bars: IconBar[]): string => {
  if (bars.length === 0 || bars.every((bar) => bar.provider === 'None')) return 'default'
  return bars
    .map(
      (bar) =>
        `${bar.provider}:${bar.weight}:${bar.usedPercent === null ? 'n' : bar.usedPercent.toFixed(1)}`,
    )
    .join('|')
}

const TOP_PANEL_DESKTOPS = /(gnome|unity|pantheon|budgie|xfce|mate)/i

export const resolveTooltipTheme = (
  theme: ThemeMode,
  shouldUseDarkColors: boolean = nativeTheme?.shouldUseDarkColors ?? true,
): ResolvedTheme => {
  if (theme === 'light' || theme === 'dark') return theme
  return shouldUseDarkColors ? 'dark' : 'light'
}

export const detectDesktopEnvironment = (environment: NodeJS.ProcessEnv = process.env): string =>
  [environment.XDG_CURRENT_DESKTOP, environment.XDG_SESSION_DESKTOP, environment.DESKTOP_SESSION]
    .filter((value): value is string => Boolean(value))
    .join(':')

export const resolveTooltipSide = (
  position: TooltipPosition,
  platform: NodeJS.Platform = process.platform,
  desktopEnvironment: string = detectDesktopEnvironment(),
): TooltipSide => {
  if (position === 'above' || position === 'below') return position
  if (platform === 'win32') return 'above'
  if (platform === 'darwin') return 'below'
  return TOP_PANEL_DESKTOPS.test(desktopEnvironment) ? 'below' : 'above'
}

export class TrayManager {
  private tray: Tray | null = null
  private nativeTooltipSuppression: NativeTooltipSuppressionHandle | null = null
  private tooltip: TooltipWindow | null = null
  private defaultImageCache: NativeImage | null = null
  private lastRenderedIconKey: string | null = null
  private lastUsageBars: IconBar[] = []
  private lastTooltipData: { cards: TooltipCard[]; scale: number } = { cards: [], scale: 100 }
  private readonly activeNotifications = new Set<Notification>()
  private refreshUsage: (() => void) | null = null
  private settings: TraySettings
  private tooltipSide: TooltipSide
  private tooltipTheme: ResolvedTheme
  private readonly desktopEnvironment: string
  private quitting = false
  private readonly handleNativeThemeUpdated = (): void => {
    if ((this.settings.theme ?? 'system') !== 'system') return
    this.tooltipTheme = resolveTooltipTheme('system')
    this.tooltip?.updateTheme(this.tooltipTheme)
  }

  public constructor(
    private readonly windowTarget: BrowserWindow | TrayWindowHost,
    settings: TraySettings,
    private readonly logger: AppLogger,
    private readonly platform: NodeJS.Platform = process.platform,
    desktopEnvironment: string = detectDesktopEnvironment(),
    private readonly suppressNativeTooltip: (
      logger: AppLogger,
    ) => NativeTooltipSuppressionHandle | null = suppressWindowsNativeTrayTooltip,
    private readonly onTooltipIdleDestroyed?: () => void,
  ) {
    this.settings = { ...settings }
    this.desktopEnvironment = desktopEnvironment
    this.tooltipSide = resolveTooltipSide(
      settings.visual?.position ?? 'auto',
      platform,
      desktopEnvironment,
    )
    this.tooltipTheme = resolveTooltipTheme(settings.theme ?? 'system')
    nativeTheme?.on?.('updated', this.handleNativeThemeUpdated)
    this.updateTrayIcon()
  }

  public applySettings(settings: TraySettings): void {
    this.settings = { ...settings }
    this.tooltipSide = resolveTooltipSide(
      settings.visual?.position ?? 'auto',
      this.platform,
      this.desktopEnvironment,
    )
    this.tooltipTheme = resolveTooltipTheme(settings.theme ?? 'system')
    this.tooltip?.updateSide(this.tooltipSide)
    this.tooltip?.updateTheme(this.tooltipTheme)
    this.updateTrayIcon()
  }

  public setResolvedTheme(theme: ResolvedTheme): void {
    this.tooltipTheme = theme
    this.tooltip?.updateTheme(theme)
  }

  public setUsage(bars: IconBar[]): void {
    this.lastUsageBars = bars
    if (!this.tray) return
    const nextKey = iconBarsKey(bars)
    if (nextKey === this.lastRenderedIconKey) return
    try {
      const image =
        nextKey === 'default'
          ? this.defaultTrayImage()
          : nativeImage.createFromBuffer(renderTrayIconPng(bars))
      this.tray.setImage(image)
      this.lastRenderedIconKey = nextKey
    } catch (error) {
      this.logger.error('TrayManager', 'Usage tray icon could not be rendered.', error)
    }
  }

  public setTooltip(cards: TooltipCard[], scale: number): void {
    this.lastTooltipData = { cards, scale }
    if (!cards.some((card) => !card.hide)) {
      this.setUsage([])
    }
    this.tooltip?.updateData(cards, scale)
  }

  public setTooltipScale(scale: number): void {
    this.lastTooltipData = { ...this.lastTooltipData, scale }
    this.tooltip?.updateScale(scale)
  }

  public setRefreshHandler(handler: () => void): void {
    this.refreshUsage = handler
  }

  public hasTrayIcon(): boolean {
    return this.tray !== null
  }

  public shouldMinimizeOnClose(): boolean {
    return !this.quitting && this.settings.minimizeToTrayOnClose && this.tray !== null
  }

  public showNotification(_level: NotificationLevel, message: string): boolean {
    if (!this.tray) return false
    const notification = new Notification({ body: message, silent: false })
    notification.on('click', () => {
      this.logger.info('TrayManager', 'Notification read and dismissed.', { body: message })
      this.removeNotification(notification)
    })
    notification.once?.('close', () => {
      this.activeNotifications.delete(notification)
    })
    notification.once?.('failed', () => {
      this.activeNotifications.delete(notification)
    })
    this.activeNotifications.add(notification)
    notification.show()
    return true
  }

  public prepareToQuit(): void {
    this.quitting = true
    nativeTheme?.off?.('updated', this.handleNativeThemeUpdated)
    for (const notification of this.activeNotifications) {
      this.removeNotification(notification)
    }
    this.destroyTrayIcon()
  }

  public dispose(): void {
    nativeTheme?.off?.('updated', this.handleNativeThemeUpdated)
    this.destroyTrayIcon()
  }

  private removeNotification(notification: Notification): void {
    this.activeNotifications.delete(notification)
    try {
      notification.close()
    } catch (error) {
      this.logger.warn('TrayManager', 'Notification could not be dismissed.', error)
    }
  }

  private updateTrayIcon(): void {
    if (this.quitting || !this.settings.showTrayIcon) {
      this.destroyTrayIcon()
      return
    }
    if (this.tray) return
    try {
      const tray = new Tray(this.defaultTrayImage())
      this.tray = tray
      this.lastRenderedIconKey = 'default'
      if (this.platform === 'win32') {
        this.nativeTooltipSuppression = this.suppressNativeTooltip(this.logger)
      }
      const tooltip = new TooltipWindow(
        this.tooltipSide,
        () => this.trayAnchor(),
        this.logger,
        this.tooltipTheme,
        undefined,
        this.onTooltipIdleDestroyed,
      )
      this.tooltip = tooltip
      tooltip.updateData(this.lastTooltipData.cards, this.lastTooltipData.scale)
      if (this.lastUsageBars.length > 0) this.setUsage(this.lastUsageBars)
      this.updateContextMenu()
      tray.on('click', () => {
        if (this.platform === 'linux') tooltip.toggle()
        else this.showWindow()
      })
      tray.on('mouse-enter', () => tooltip.show())
      tray.on('mouse-leave', () => tooltip.hide())
      tooltip.preload()
    } catch (error) {
      this.logger.error('TrayManager', 'System tray icon could not be created.', error)
      this.nativeTooltipSuppression?.dispose()
      this.nativeTooltipSuppression = null
      this.tray?.destroy()
      this.tray = null
      this.tooltip?.dispose()
      this.tooltip = null
    }
  }

  private updateContextMenu(): void {
    const tray = this.tray
    if (!tray) return
    tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(this.platform === 'linux'
          ? [
              {
                label: 'Usage (double-click)',
                click: () => this.tooltip?.toggle(),
              },
            ]
          : []),
        { label: 'Settings', click: () => this.showSettings() },
        { label: 'Refresh', click: () => this.refreshUsage?.() },
        { label: 'Exit', role: 'quit' as const },
      ]),
    )
  }

  private trayAnchor(): Rectangle | null {
    if (this.platform === 'linux') return null
    const bounds = this.tray?.getBounds()
    if (!bounds || bounds.width <= 0 || bounds.height <= 0) return null
    const center = {
      x: bounds.x + Math.floor(bounds.width / 2),
      y: bounds.y + Math.floor(bounds.height / 2),
    }
    const display = screen.getDisplayNearestPoint(center).bounds
    const isInside =
      center.x >= display.x &&
      center.x <= display.x + display.width &&
      center.y >= display.y &&
      center.y <= display.y + display.height
    return isInside ? bounds : null
  }

  private showWindow(): void {
    if (isTrayWindowHost(this.windowTarget)) {
      void Promise.resolve(this.windowTarget.showWindow()).catch((error: unknown) => {
        this.logger.error('TrayManager', 'Application window could not be opened.', error)
      })
      return
    }
    if (this.windowTarget.isDestroyed()) return
    if (this.windowTarget.isMinimized()) this.windowTarget.restore()
    this.windowTarget.show()
    this.windowTarget.focus()
  }

  private showSettings(): void {
    if (isTrayWindowHost(this.windowTarget)) {
      void Promise.resolve(this.windowTarget.showSettings()).catch((error: unknown) => {
        this.logger.error('TrayManager', 'Application settings could not be opened.', error)
      })
      return
    }
    this.showWindow()
    if (!this.windowTarget.isDestroyed()) {
      this.windowTarget.webContents.send(IpcChannel.SettingsOpenRequested)
    }
  }

  private defaultTrayImage(): NativeImage {
    if (this.defaultImageCache) return this.defaultImageCache
    const iconPath = app.isPackaged
      ? join(process.resourcesPath, 'icon.png')
      : join(app.getAppPath(), 'build', 'icon.png')
    const sourceImage = nativeImage.createFromPath(iconPath)
    if (sourceImage.isEmpty()) throw new Error(`Tray icon could not be read from ${iconPath}.`)
    this.defaultImageCache = sourceImage.resize({ width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE })
    return this.defaultImageCache
  }

  private destroyTrayIcon(): void {
    this.nativeTooltipSuppression?.dispose()
    this.nativeTooltipSuppression = null
    this.tray?.destroy()
    this.tray = null
    this.tooltip?.dispose()
    this.tooltip = null
    this.defaultImageCache = null
    this.lastRenderedIconKey = null
  }
}
