import type {
  AppSettings,
  AppSettingsPatch,
  BootstrapPayload,
  RendererLogEntry,
  ResolvedTheme,
  UpdateStateEvent,
  UsageSnapshotEvent,
} from './types'

export enum IpcChannel {
  AppBootstrap = 'app:bootstrap',
  SettingsSave = 'settings:save',
  WindowAlwaysOnTop = 'window:always-on-top',
  WindowMinimize = 'window:minimize',
  WindowToggleMaximize = 'window:toggle-maximize',
  WindowClose = 'window:close',
  WindowIsMaximized = 'window:is-maximized',
  ThemeSet = 'theme:set',
  ShellOpenExternal = 'shell:open-external',
  LogsOpenDirectory = 'logs:open-directory',
  LogWrite = 'logs:write',
  UpdatesCheck = 'updates:check',
  UpdatesInstall = 'updates:install',
  UpdateState = 'event:update-state',
  WindowMaximizedChanged = 'event:window-maximized-changed',
  SettingsOpenRequested = 'event:settings-open-requested',
  UsageRefreshRequest = 'usage:refresh-request',
  NotificationTest = 'notification:test',
  UsageSnapshot = 'usage:snapshot',
  UsageSnapshotChanged = 'event:usage-snapshot-changed',
}

export interface SessionLensApi {
  bootstrap(): Promise<BootstrapPayload>
  saveSettings(patch: AppSettingsPatch): Promise<AppSettings>
  setAlwaysOnTop(enabled: boolean): Promise<void>
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  isWindowMaximized(): Promise<boolean>
  setTheme(theme: ResolvedTheme): Promise<void>
  openExternal(url: string): Promise<void>
  openLogsDirectory(): Promise<void>
  writeLog(entry: RendererLogEntry): void
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  onUpdateState(listener: (event: UpdateStateEvent) => void): () => void
  onWindowMaximizedChange(listener: (maximized: boolean) => void): () => void
  onSettingsOpenRequested(listener: () => void): () => void
  requestUsageRefresh(): Promise<void>
  sendTestNotification(): Promise<void>
  getUsageSnapshot(): Promise<UsageSnapshotEvent | null>
  onUsageSnapshot(listener: (event: UsageSnapshotEvent) => void): () => void
}
