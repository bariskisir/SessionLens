import type { AppSettings, AppSettingsPatch } from '@shared/types'

type PersistSettings = (patch: AppSettingsPatch) => Promise<AppSettings>

export const applySettingsPatch = (current: AppSettings, patch: AppSettingsPatch): AppSettings => {
  const next: AppSettings = { ...current }
  if (patch.uiLanguage !== undefined) next.uiLanguage = patch.uiLanguage
  if (patch.theme !== undefined) next.theme = patch.theme
  if (patch.accentColor !== undefined) next.accentColor = patch.accentColor
  if (patch.pageZoom !== undefined) next.pageZoom = patch.pageZoom
  if (patch.timeFormat !== undefined) next.timeFormat = patch.timeFormat
  if (patch.startOnStartup !== undefined) next.startOnStartup = patch.startOnStartup
  if (patch.alwaysOnTop !== undefined) next.alwaysOnTop = patch.alwaysOnTop
  if (patch.showTrayIcon !== undefined) next.showTrayIcon = patch.showTrayIcon
  if (patch.minimizeToTrayOnClose !== undefined) {
    next.minimizeToTrayOnClose = patch.minimizeToTrayOnClose
  }
  if (patch.startMinimized !== undefined) next.startMinimized = patch.startMinimized
  if (patch.autoUpdate !== undefined) next.autoUpdate = patch.autoUpdate
  if (patch.telemetryEnabled !== undefined) next.telemetryEnabled = patch.telemetryEnabled
  if (patch.unattendedUpdates !== undefined) next.unattendedUpdates = patch.unattendedUpdates
  if (patch.logLevel !== undefined) next.logLevel = patch.logLevel
  if (patch.refresh !== undefined) next.refresh = patch.refresh
  if (patch.notification !== undefined) next.notification = patch.notification
  if (patch.visual !== undefined) next.visual = patch.visual
  if (patch.providers !== undefined) next.providers = patch.providers
  return next
}

export class SettingsPersistenceQueue {
  private tail: Promise<void> = Promise.resolve()

  public enqueue(patch: AppSettingsPatch, persist: PersistSettings): Promise<AppSettings> {
    const operation = this.tail.then(() => persist(patch))
    this.tail = operation.then(
      () => undefined,
      () => undefined,
    )
    return operation
  }
}
