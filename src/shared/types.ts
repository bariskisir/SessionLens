import type {
  ACCENT_COLORS,
  APP_LOCALES,
  ICON_LAYOUT_MODES,
  LOG_LEVELS,
  PROVIDER_AUTH_KINDS,
  THEME_MODES,
  TIME_FORMATS,
  TOOLTIP_POSITIONS,
} from './constants'

export type AppLocale = (typeof APP_LOCALES)[number]
export type ThemeMode = (typeof THEME_MODES)[number]
export type ResolvedTheme = Exclude<ThemeMode, 'system'>
export type AccentColor = (typeof ACCENT_COLORS)[number]
export type TimeFormat = (typeof TIME_FORMATS)[number]
export type LogLevel = (typeof LOG_LEVELS)[number]
export type IconLayoutMode = (typeof ICON_LAYOUT_MODES)[number]
export type TooltipPosition = (typeof TOOLTIP_POSITIONS)[number]
export type ProviderAuthKind = (typeof PROVIDER_AUTH_KINDS)[number]
export type DesktopPlatform = 'win32' | 'darwin' | 'linux'
export type NotificationLevel = 'reset' | 'high' | 'critical'

export interface RefreshSettings {
  minute: number
}

export interface TelegramSettings {
  token: string | null
  chatId: string
  enabled: boolean
}

export interface DiscordSettings {
  webhookUrl: string | null
  username: string
  enabled: boolean
}

export interface NotificationSettings {
  high: number
  critical: number
  telegram: TelegramSettings
  discord: DiscordSettings
  enabled: boolean
}

export interface TrayIconLayoutSettings {
  mode: IconLayoutMode
  bars: Record<string, number>
}

export interface VisualSettings {
  scale: number
  position: TooltipPosition
  iconLayout: TrayIconLayoutSettings
}

export interface ProviderSettings {
  name: string
  type: ProviderAuthKind
  credential: string | null
  apiKey: string | null
  enabled: boolean
  refreshToken: boolean
  id: string | null
  startWindowAfterReset: boolean | null
}

export interface ProviderCapabilities {
  barProvider: boolean
  warmWindow: boolean
}

export interface ProviderDescriptor {
  id: string
  name: string
  displayOrder: number
  settingsOrder: number
  authKind: ProviderAuthKind
  credentialEnvVar: string | null
  iconKey: string | null
  capabilities: ProviderCapabilities
}

export interface AppSettings {
  settingsRevision: 4
  uiLanguage: AppLocale
  theme: ThemeMode
  accentColor: AccentColor
  pageZoom: number
  timeFormat: TimeFormat
  startOnStartup: boolean
  alwaysOnTop: boolean
  showTrayIcon: boolean
  minimizeToTrayOnClose: boolean
  startMinimized: boolean
  autoUpdate: boolean
  telemetryEnabled: boolean
  unattendedUpdates: boolean
  logLevel: LogLevel
  refresh: RefreshSettings
  notification: NotificationSettings
  visual: VisualSettings
  providers: ProviderSettings[]
}

export type AppSettingsPatch = {
  [Key in keyof Omit<AppSettings, 'settingsRevision'>]?: AppSettings[Key] | undefined
}

export interface WarmupTarget {
  key: string
  bucketId?: string | null
  groupName?: string | null
  modelIds?: string[]
  resetAt?: string | null
  remainingFraction?: number | null
}

export interface UsageWindow {
  providerId: string
  providerName: string
  label: string
  usedPercent: number
  resetText?: string | null
  subLabel?: string | null
  resetAt?: string | null
  bucketId?: string | null
  warmupTarget?: WarmupTarget | null
}

export interface MetricResult {
  kind: 'metric'
  providerId: string
  providerName: string
  plan?: string | null
  windows: UsageWindow[]
  notice?: string | null
}

export interface BalanceResult {
  kind: 'balance'
  providerId: string
  providerName: string
  balanceText: string
  usdAmount?: number | null
  cnyAmount?: number | null
}

export type ProviderResult = MetricResult | BalanceResult

export interface UsageSnapshot {
  results: ProviderResult[]
  windows: UsageWindow[]
}

export interface TooltipMetric {
  label: string
  percent: number
  detail: string
  sub?: string | null
}

export interface TooltipCard {
  title: string
  plan?: string | null
  metrics: TooltipMetric[]
  lines: string[]
  hide?: boolean
  icon?: string | null
  notice?: string | null
}

export interface UsageSnapshotEvent {
  cards: TooltipCard[]
  scale: number
  updatedAt: string
}

export interface BootstrapPayload {
  settings: AppSettings
  platform: DesktopPlatform
  version: string
  environmentApiKeys: Record<string, string>
}

export interface RendererLogEntry {
  level: LogLevel
  module: string
  message: string
  details?: string
}

export interface UpdateStateEvent {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error'
  version?: string
  percent?: number
  releaseNotes?: string
  message?: string
  pageUrl?: string
}
