import { join } from 'node:path'
import type { ResolvedTheme, TooltipCard } from '@shared/types'
import { BrowserWindow, type Rectangle, screen } from 'electron'
import type { AppLogger } from '../logging/Logger'

export type TooltipSide = 'above' | 'below'

const TOOLTIP_MARGIN = 8
const TOOLTIP_MEASURE_TIMEOUT_MS = 3_000
export const DEFAULT_TOOLTIP_IDLE_DESTROY_MS = 0

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

export const withTimeout = <T>(promise: Promise<T>, timeoutMs: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Operation timed out after ${timeoutMs} ms.`)),
      timeoutMs,
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })

export class TooltipWindow {
  private window: BrowserWindow | null = null
  private loadPromise: Promise<BrowserWindow | null> | null = null
  private idleDestroyTimer: ReturnType<typeof setTimeout> | null = null
  private cachedRender: {
    window: BrowserWindow
    payload: string
    size: { width: number; height: number }
  } | null = null
  private inFlightRender: {
    window: BrowserWindow
    payload: string
    sequence: number
  } | null = null
  private data: { cards: TooltipCard[]; scale: number; theme: ResolvedTheme }
  private active = false
  private renderSequence = 0
  private disposed = false

  public constructor(
    private side: TooltipSide,
    private readonly resolveAnchor: () => Rectangle | null,
    private readonly logger: AppLogger,
    theme: ResolvedTheme = 'dark',
    private readonly idleDestroyMs: number = DEFAULT_TOOLTIP_IDLE_DESTROY_MS,
    private readonly onIdleDestroyed?: () => void,
  ) {
    this.data = { cards: [], scale: 100, theme }
  }

  public preload(): void {
    if (this.disposed) return
    this.clearIdleDestroyTimer()
    void this.ensureWindow().then((window) => {
      if (window && !window.isDestroyed() && !this.disposed && this.hasVisibleCards()) {
        void this.syncContent()
      }
    })
  }

  public hasVisibleCards(): boolean {
    return this.data.cards.some((card) => !card.hide)
  }

  public isVisible(): boolean {
    return Boolean(this.window && !this.window.isDestroyed() && this.window.isVisible())
  }

  public updateData(cards: TooltipCard[], scale: number): void {
    this.data = { ...this.data, cards, scale }
    if (!this.hasVisibleCards()) {
      this.cachedRender = null
      this.hide()
      return
    }
    if (this.active || this.isVisible() || this.hasLiveWindow()) {
      void this.syncContent()
    }
  }

  public updateScale(scale: number): void {
    this.data = { ...this.data, scale }
    if ((this.active || this.isVisible() || this.hasLiveWindow()) && this.hasVisibleCards()) {
      void this.syncContent()
    }
  }

  public updateSide(side: TooltipSide): void {
    this.side = side
    if ((this.active || this.isVisible()) && this.hasVisibleCards()) {
      void this.syncContent()
    }
  }

  public updateTheme(theme: ResolvedTheme): void {
    if (this.data.theme === theme) return
    this.data = { ...this.data, theme }
    if ((this.active || this.isVisible() || this.hasLiveWindow()) && this.hasVisibleCards()) {
      void this.syncContent()
    }
  }

  public show(): void {
    if (this.disposed || !this.hasVisibleCards()) return
    this.active = true
    this.clearIdleDestroyTimer()
    if (this.isVisible()) {
      this.raiseWindow()
      return
    }
    const window = this.window
    if (window && !window.isDestroyed() && !this.loadPromise) {
      const context = this.resolveDisplayContext()
      const payload = this.buildPayload(context.maxWidth, context.maxHeight)
      if (
        this.cachedRender &&
        this.cachedRender.window === window &&
        this.cachedRender.payload === payload
      ) {
        this.renderSequence += 1
        try {
          this.placeAndPresent(window, this.cachedRender.size, context)
          return
        } catch (error) {
          this.logger.warn('TooltipWindow', 'Tray tooltip popup could not be shown.', error)
          this.invalidateWindow(window)
        }
      } else if (
        this.inFlightRender &&
        this.inFlightRender.window === window &&
        this.inFlightRender.payload === payload &&
        this.inFlightRender.sequence === this.renderSequence
      ) {
        return
      }
    }
    void this.syncContent()
  }

  public hide(): void {
    this.active = false
    this.renderSequence += 1
    if (this.window && !this.window.isDestroyed()) {
      this.window.hide()
      this.scheduleIdleDestroy()
    }
  }

  public toggle(): void {
    if (this.isVisible()) {
      this.hide()
      return
    }
    this.show()
  }

  public dispose(): void {
    this.disposed = true
    this.active = false
    this.renderSequence += 1
    this.destroyWindow()
  }

  private hasLiveWindow(): boolean {
    return Boolean(this.loadPromise || (this.window && !this.window.isDestroyed()))
  }

  private buildPayload(maxWidth: number, maxHeight: number): string {
    return JSON.stringify({ ...this.data, maxWidth, maxHeight })
  }

  private raiseWindow(): void {
    const window = this.window
    if (!window || window.isDestroyed()) return
    window.setAlwaysOnTop(false)
    window.setAlwaysOnTop(true, 'pop-up-menu')
    window.moveTop()
  }

  private async syncContent(): Promise<void> {
    if (this.disposed || !this.hasVisibleCards()) return
    const sequence = ++this.renderSequence
    const window = await this.ensureWindow()
    if (!window || window.isDestroyed()) return
    if (this.disposed || sequence !== this.renderSequence) return

    const context = this.resolveDisplayContext()
    const payload = this.buildPayload(context.maxWidth, context.maxHeight)
    let size: { width: number; height: number }
    if (
      this.cachedRender &&
      this.cachedRender.window === window &&
      this.cachedRender.payload === payload
    ) {
      size = this.cachedRender.size
    } else {
      const currentInFlight = { window, payload, sequence }
      this.inFlightRender = currentInFlight
      try {
        size = await this.measure(window, payload)
      } catch (error) {
        if (this.inFlightRender === currentInFlight) this.inFlightRender = null
        this.logger.warn('TooltipWindow', 'Tray tooltip content could not be rendered.', error)
        this.invalidateWindow(window)
        return
      }
      if (this.inFlightRender === currentInFlight) this.inFlightRender = null
      if (this.window !== window || window.isDestroyed()) return
      this.cachedRender = { window, payload, size }
    }

    if (this.disposed || sequence !== this.renderSequence) return
    if (!this.active) {
      if (!window.isVisible()) this.scheduleIdleDestroy()
      return
    }

    try {
      this.placeAndPresent(window, size, context)
    } catch (error) {
      this.logger.warn('TooltipWindow', 'Tray tooltip popup could not be shown.', error)
      this.invalidateWindow(window)
    }
  }

  private ensureWindow(): Promise<BrowserWindow | null> {
    if (this.loadPromise) return this.loadPromise
    if (this.window && !this.window.isDestroyed()) return Promise.resolve(this.window)
    this.window = null
    const pending = this.loadWindow().finally(() => {
      if (this.loadPromise === pending) this.loadPromise = null
    })
    this.loadPromise = pending
    return pending
  }

  private async loadWindow(): Promise<BrowserWindow | null> {
    const window = this.createWindow()
    try {
      const devUrl = process.env.VITE_DEV_SERVER_URL
      if (devUrl) await window.loadURL(`${devUrl.replace(/\/$/, '')}/tray-tooltip/index.html`)
      else await window.loadFile(join(__dirname, '../renderer/tray-tooltip/index.html'))
    } catch (error) {
      this.logger.error('TooltipWindow', 'Tray tooltip document could not be loaded.', error)
      this.destroyWindow()
      return null
    }
    if (this.disposed || this.window !== window || window.isDestroyed()) return null
    return window
  }

  private createWindow(): BrowserWindow {
    const previous = this.window
    this.window = null
    if (previous && !previous.isDestroyed()) previous.destroy()

    const window = new BrowserWindow({
      width: 280,
      height: 120,
      show: false,
      frame: false,
      transparent: true,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        webgl: false,
        enableWebSQL: false,
        backgroundThrottling: false,
        devTools: false,
      },
    })
    window.setAlwaysOnTop(true, 'pop-up-menu')
    window.setIgnoreMouseEvents(true)
    window.webContents.setBackgroundThrottling(false)
    window.webContents.on('render-process-gone', () => this.invalidateWindow(window))
    this.window = window
    return window
  }

  private resolveDisplayContext(): {
    anchor: Rectangle | null
    work: Rectangle
    maxWidth: number
    maxHeight: number
  } {
    const anchor = this.resolveAnchor()
    const display = anchor
      ? screen.getDisplayNearestPoint({
          x: anchor.x + Math.floor(anchor.width / 2),
          y: anchor.y + Math.floor(anchor.height / 2),
        })
      : screen.getPrimaryDisplay()
    const work = display.workArea
    return {
      anchor,
      work,
      maxWidth: Math.max(120, work.width - TOOLTIP_MARGIN * 2),
      maxHeight: Math.max(80, work.height - TOOLTIP_MARGIN * 2),
    }
  }

  private async measure(
    window: BrowserWindow,
    payload: string,
  ): Promise<{ width: number; height: number }> {
    const measured = (await withTimeout(
      window.webContents.executeJavaScript(
        `(()=>{try{window.setTooltip(${payload})}catch(e){return{error:String(e)}}const p=document.querySelector('.panel');if(!p)return{error:'no panel'};const r=p.getBoundingClientRect();return{width:Math.ceil(r.width),height:Math.ceil(r.height)}})()`,
      ),
      TOOLTIP_MEASURE_TIMEOUT_MS,
    )) as { width?: number; height?: number; error?: string }
    if (measured.error) throw new Error(`Tooltip render failed: ${measured.error}`)
    return {
      width: Math.max(1, Math.ceil(measured.width ?? 260)),
      height: Math.max(1, Math.ceil(measured.height ?? 60)),
    }
  }

  private placeAndPresent(
    window: BrowserWindow,
    size: { width: number; height: number },
    context: { anchor: Rectangle | null; work: Rectangle; maxWidth: number; maxHeight: number },
  ): void {
    const { anchor, work } = context
    const width = Math.max(1, Math.min(size.width, work.width - TOOLTIP_MARGIN * 2))
    const height = Math.max(1, Math.min(size.height, work.height - TOOLTIP_MARGIN * 2))
    const x = anchor
      ? clamp(
          anchor.x + Math.floor(anchor.width / 2) - Math.floor(width / 2),
          work.x + TOOLTIP_MARGIN,
          work.x + work.width - width - TOOLTIP_MARGIN,
        )
      : work.x + work.width - width - TOOLTIP_MARGIN
    const y = anchor
      ? this.verticalPosition(anchor, height, work)
      : this.side === 'below'
        ? work.y + TOOLTIP_MARGIN
        : work.y + work.height - height - TOOLTIP_MARGIN

    const wasVisible = window.isVisible()
    window.setBounds({ x, y, width, height })
    if (!wasVisible) window.showInactive()
    this.raiseWindow()
  }

  private verticalPosition(anchor: Rectangle, height: number, work: Rectangle): number {
    const minY = work.y + TOOLTIP_MARGIN
    const maxY = work.y + work.height - height - TOOLTIP_MARGIN
    const above = anchor.y - height - TOOLTIP_MARGIN
    const below = anchor.y + anchor.height + TOOLTIP_MARGIN
    const preferred = this.side === 'above' ? above : below
    if (preferred >= minY && preferred <= maxY) return preferred
    const opposite = this.side === 'above' ? below : above
    if (opposite >= minY && opposite <= maxY) return opposite
    return clamp(preferred, minY, maxY)
  }

  private invalidateWindow(stale: BrowserWindow): void {
    if (this.window !== stale) return
    this.destroyWindow()
  }

  private clearIdleDestroyTimer(): void {
    if (this.idleDestroyTimer) {
      clearTimeout(this.idleDestroyTimer)
      this.idleDestroyTimer = null
    }
  }

  private scheduleIdleDestroy(): void {
    this.clearIdleDestroyTimer()
    if (this.disposed || this.idleDestroyMs <= 0 || !this.window) return
    this.idleDestroyTimer = setTimeout(() => {
      this.idleDestroyTimer = null
      if (!this.active && !this.isVisible()) {
        this.destroyWindow()
        this.onIdleDestroyed?.()
      }
    }, this.idleDestroyMs)
    this.idleDestroyTimer.unref?.()
  }

  private destroyWindow(): void {
    this.clearIdleDestroyTimer()
    const window = this.window
    this.window = null
    this.loadPromise = null
    this.cachedRender = null
    this.inFlightRender = null
    if (window && !window.isDestroyed()) window.destroy()
  }
}
