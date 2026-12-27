import { APP_NAME } from '@shared/appInfo'
import {
  ACCENT_COLORS,
  APP_LOCALES,
  ICON_LAYOUT_MODES,
  LOG_LEVELS,
  PAGE_ZOOM_LIMITS,
  PROVIDER_AUTH_KINDS,
  REFRESH_MAX_MINUTES,
  THEME_MODES,
  TIME_FORMATS,
  TOOLTIP_POSITIONS,
  VISUAL_SCALE_LIMITS,
} from '@shared/constants'
import { DEFAULT_SETTINGS } from '@shared/defaults'
import { BAR_PROVIDER_NAMES, PROVIDER_CATALOG } from '@shared/providers'
import type {
  AccentColor,
  AppLocale,
  AppSettings,
  AppSettingsPatch,
  DiscordSettings,
  IconLayoutMode,
  LogLevel,
  NotificationSettings,
  ProviderAuthKind,
  ProviderDescriptor,
  ProviderSettings,
  RefreshSettings,
  TelegramSettings,
  ThemeMode,
  TimeFormat,
  TooltipPosition,
  TrayIconLayoutSettings,
  VisualSettings,
} from '@shared/types'

export type ValidationResult<T> = { success: true; data: T } | { success: false; error: Error }

export interface SchemaValidator<T> {
  safeParse(input: unknown): ValidationResult<T>
  parse(input: unknown): T
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const isOneOf = <T extends string>(values: readonly T[], input: unknown): input is T =>
  typeof input === 'string' && values.includes(input as T)

const isFiniteNumberInRange = (input: unknown, min: number, max: number): input is number =>
  typeof input === 'number' && Number.isFinite(input) && input >= min && input <= max

const isNullableString = (input: unknown, maxLength: number): input is string | null =>
  input === null || (typeof input === 'string' && input.length <= maxLength)

const parseTelegramSettings = (input: unknown): TelegramSettings | null => {
  const record = asRecord(input)
  if (!record || !isNullableString(record.token, 500) || typeof record.enabled !== 'boolean') {
    return null
  }
  let chatId: string
  if (typeof record.chatId === 'string' && record.chatId.length <= 128) {
    chatId = record.chatId.trim()
  } else if (typeof record.chatId === 'number' && Number.isFinite(record.chatId)) {
    chatId = String(record.chatId).trim()
  } else {
    return null
  }
  return { token: record.token, chatId, enabled: record.enabled }
}

const parseDiscordSettings = (input: unknown): DiscordSettings | null => {
  const record = asRecord(input)
  if (
    !record ||
    !isNullableString(record.webhookUrl, 2_000) ||
    typeof record.username !== 'string' ||
    record.username.length > 80 ||
    typeof record.enabled !== 'boolean'
  ) {
    return null
  }
  return { webhookUrl: record.webhookUrl, username: record.username, enabled: record.enabled }
}

const parseNotificationSettings = (input: unknown): NotificationSettings | null => {
  const record = asRecord(input)
  if (
    !record ||
    !isFiniteNumberInRange(record.high, 1, 100) ||
    !isFiniteNumberInRange(record.critical, 1, 100) ||
    typeof record.enabled !== 'boolean'
  ) {
    return null
  }
  const telegram = parseTelegramSettings(record.telegram)
  const discord = parseDiscordSettings(record.discord)
  if (!telegram || !discord) return null
  return {
    high: record.high,
    critical: record.critical,
    telegram,
    discord,
    enabled: record.enabled,
  }
}

const parseRefreshSettings = (input: unknown): RefreshSettings | null => {
  const record = asRecord(input)
  if (!record || !isFiniteNumberInRange(record.minute, 1, REFRESH_MAX_MINUTES)) return null
  return { minute: record.minute }
}

const parseTrayIconLayoutSettings = (input: unknown): TrayIconLayoutSettings | null => {
  const record = asRecord(input)
  if (!record || !isOneOf<IconLayoutMode>(ICON_LAYOUT_MODES, record.mode)) return null
  const rawBars = asRecord(record.bars)
  if (!rawBars) return null
  const bars: Record<string, number> = {}
  for (const [key, value] of Object.entries(rawBars)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null
    bars[key] = value
  }
  return { mode: record.mode, bars }
}

const parseVisualSettings = (input: unknown): VisualSettings | null => {
  const record = asRecord(input)
  if (
    !record ||
    !isFiniteNumberInRange(record.scale, VISUAL_SCALE_LIMITS.min, VISUAL_SCALE_LIMITS.max)
  ) {
    return null
  }
  const position: TooltipPosition = isOneOf<TooltipPosition>(TOOLTIP_POSITIONS, record.position)
    ? record.position
    : 'auto'
  const iconLayout = parseTrayIconLayoutSettings(record.iconLayout)
  if (!iconLayout) return null
  return { scale: record.scale, position, iconLayout }
}

const parseProviderSettings = (input: unknown): ProviderSettings | null => {
  const record = asRecord(input)
  if (!record || typeof record.name !== 'string') return null
  const name = record.name.trim()
  if (name.length === 0 || name.length > 100) return null
  if (
    !isOneOf<ProviderAuthKind>(PROVIDER_AUTH_KINDS, record.type) ||
    !isNullableString(record.credential, 200) ||
    !isNullableString(record.apiKey, 500) ||
    typeof record.enabled !== 'boolean' ||
    typeof record.refreshToken !== 'boolean' ||
    !isNullableString(record.id, 100) ||
    (record.startWindowAfterReset !== null && typeof record.startWindowAfterReset !== 'boolean')
  ) {
    return null
  }
  return {
    name,
    type: record.type,
    credential: record.credential,
    apiKey: record.apiKey,
    enabled: record.enabled,
    refreshToken: record.refreshToken,
    id: record.id,
    startWindowAfterReset: record.startWindowAfterReset,
  }
}

const parseProvidersList = (input: unknown): ProviderSettings[] | null => {
  if (!Array.isArray(input)) return null
  const providers: ProviderSettings[] = []
  for (const item of input) {
    const parsed = parseProviderSettings(item)
    if (!parsed) return null
    providers.push(parsed)
  }
  return providers
}

const fail = (message: string): ValidationResult<never> => ({
  success: false,
  error: new Error(message),
})

const createValidator = <T>(
  safeParse: (input: unknown) => ValidationResult<T>,
): SchemaValidator<T> => ({
  safeParse,
  parse: (input: unknown): T => {
    const result = safeParse(input)
    if (!result.success) throw result.error
    return result.data
  },
})

export const settingsSchema: SchemaValidator<AppSettings> = createValidator<AppSettings>(
  (input) => {
    const record = asRecord(input)
    if (!record) return fail('Settings must be an object.')
    if (record.settingsRevision !== 4) return fail('Unsupported settings revision.')
    if (!isOneOf<AppLocale>(APP_LOCALES, record.uiLanguage)) return fail('Invalid uiLanguage.')
    if (!isOneOf<ThemeMode>(THEME_MODES, record.theme)) return fail('Invalid theme.')
    if (!isOneOf<AccentColor>(ACCENT_COLORS, record.accentColor))
      return fail('Invalid accentColor.')
    if (!isFiniteNumberInRange(record.pageZoom, PAGE_ZOOM_LIMITS.min, PAGE_ZOOM_LIMITS.max)) {
      return fail('Invalid pageZoom.')
    }
    if (!isOneOf<TimeFormat>(TIME_FORMATS, record.timeFormat)) return fail('Invalid timeFormat.')
    if (
      typeof record.startOnStartup !== 'boolean' ||
      typeof record.alwaysOnTop !== 'boolean' ||
      typeof record.showTrayIcon !== 'boolean' ||
      typeof record.minimizeToTrayOnClose !== 'boolean' ||
      typeof record.startMinimized !== 'boolean' ||
      typeof record.autoUpdate !== 'boolean' ||
      typeof record.telemetryEnabled !== 'boolean' ||
      typeof record.unattendedUpdates !== 'boolean'
    ) {
      return fail('Invalid boolean setting.')
    }
    if (!isOneOf<LogLevel>(LOG_LEVELS, record.logLevel)) return fail('Invalid logLevel.')

    const refresh = parseRefreshSettings(record.refresh)
    const notification = parseNotificationSettings(record.notification)
    const visual = parseVisualSettings(record.visual)
    const providers = parseProvidersList(record.providers)
    if (!refresh || !notification || !visual || !providers) {
      return fail('Invalid nested settings section.')
    }

    if (record.minimizeToTrayOnClose && !record.showTrayIcon) {
      return fail('Minimize to tray requires the tray icon to be enabled.')
    }
    if (record.startMinimized && !record.showTrayIcon) {
      return fail('Start minimized requires the tray icon to be enabled.')
    }
    if (notification.high >= notification.critical) {
      return fail('The high threshold must be below the critical threshold.')
    }

    return {
      success: true,
      data: {
        settingsRevision: 4,
        uiLanguage: record.uiLanguage,
        theme: record.theme,
        accentColor: record.accentColor,
        pageZoom: record.pageZoom,
        timeFormat: record.timeFormat,
        startOnStartup: record.startOnStartup,
        alwaysOnTop: record.alwaysOnTop,
        showTrayIcon: record.showTrayIcon,
        minimizeToTrayOnClose: record.minimizeToTrayOnClose,
        startMinimized: record.startMinimized,
        autoUpdate: record.autoUpdate,
        telemetryEnabled: record.telemetryEnabled,
        unattendedUpdates: record.unattendedUpdates,
        logLevel: record.logLevel,
        refresh,
        notification,
        visual,
        providers,
      },
    }
  },
)

const ALLOWED_PATCH_KEYS = new Set<string>([
  'uiLanguage',
  'theme',
  'accentColor',
  'pageZoom',
  'timeFormat',
  'startOnStartup',
  'alwaysOnTop',
  'showTrayIcon',
  'minimizeToTrayOnClose',
  'startMinimized',
  'autoUpdate',
  'telemetryEnabled',
  'unattendedUpdates',
  'logLevel',
  'refresh',
  'notification',
  'visual',
  'providers',
])

export const settingsPatchSchema: SchemaValidator<AppSettingsPatch> =
  createValidator<AppSettingsPatch>((input) => {
    const record = asRecord(input)
    if (!record) return fail('Settings patch must be an object.')
    const keys = Object.keys(record)
    if (keys.length === 0) return fail('At least one setting must be provided.')

    const patch: AppSettingsPatch = {}
    for (const key of keys) {
      if (!ALLOWED_PATCH_KEYS.has(key)) return fail(`Unknown setting: ${key}`)
      const value = record[key]
      if (value === undefined) continue
      switch (key) {
        case 'uiLanguage':
          if (!isOneOf<AppLocale>(APP_LOCALES, value)) return fail('Invalid uiLanguage.')
          patch.uiLanguage = value
          break
        case 'theme':
          if (!isOneOf<ThemeMode>(THEME_MODES, value)) return fail('Invalid theme.')
          patch.theme = value
          break
        case 'accentColor':
          if (!isOneOf<AccentColor>(ACCENT_COLORS, value)) return fail('Invalid accentColor.')
          patch.accentColor = value
          break
        case 'pageZoom':
          if (!isFiniteNumberInRange(value, PAGE_ZOOM_LIMITS.min, PAGE_ZOOM_LIMITS.max)) {
            return fail('Invalid pageZoom.')
          }
          patch.pageZoom = value
          break
        case 'timeFormat':
          if (!isOneOf<TimeFormat>(TIME_FORMATS, value)) return fail('Invalid timeFormat.')
          patch.timeFormat = value
          break
        case 'startOnStartup':
        case 'alwaysOnTop':
        case 'showTrayIcon':
        case 'minimizeToTrayOnClose':
        case 'startMinimized':
        case 'autoUpdate':
        case 'telemetryEnabled':
        case 'unattendedUpdates':
          if (typeof value !== 'boolean') return fail(`Invalid ${key}.`)
          patch[key] = value
          break
        case 'logLevel':
          if (!isOneOf<LogLevel>(LOG_LEVELS, value)) return fail('Invalid logLevel.')
          patch.logLevel = value
          break
        case 'refresh': {
          const parsed = parseRefreshSettings(value)
          if (!parsed) return fail('Invalid refresh settings.')
          patch.refresh = parsed
          break
        }
        case 'notification': {
          const parsed = parseNotificationSettings(value)
          if (!parsed) return fail('Invalid notification settings.')
          patch.notification = parsed
          break
        }
        case 'visual': {
          const parsed = parseVisualSettings(value)
          if (!parsed) return fail('Invalid visual settings.')
          patch.visual = parsed
          break
        }
        case 'providers': {
          const parsed = parseProvidersList(value)
          if (!parsed) return fail('Invalid providers list.')
          patch.providers = parsed
          break
        }
      }
    }

    if (Object.keys(patch).length === 0) return fail('At least one setting must be provided.')
    return { success: true, data: patch }
  })

const normalizeProvider = (
  provider: ProviderSettings,
  descriptor: ProviderDescriptor | null,
): ProviderSettings => ({
  name: provider.name.trim() || (descriptor?.name ?? provider.name),
  type: PROVIDER_AUTH_KINDS.includes(provider.type)
    ? provider.type
    : (descriptor?.authKind ?? 'apiKey'),
  credential: provider.credential?.trim() || (descriptor?.credentialEnvVar ?? null),
  apiKey: provider.apiKey?.trim() || null,
  enabled: provider.enabled,
  refreshToken: provider.refreshToken,
  id: provider.id?.trim() || (descriptor?.id ?? null),
  startWindowAfterReset:
    provider.startWindowAfterReset ?? descriptor?.capabilities.warmWindow ?? null,
})

const normalizeNotification = (notification: NotificationSettings): NotificationSettings => {
  const telegram = {
    token: notification.telegram.token?.trim() || null,
    chatId: notification.telegram.chatId.trim(),
    enabled: notification.telegram.enabled,
  }
  const discord = {
    webhookUrl: notification.discord.webhookUrl?.trim() || null,
    username: notification.discord.username.trim() || APP_NAME,
    enabled: notification.discord.enabled,
  }
  let high = notification.high
  let critical = notification.critical
  if (high >= critical) {
    const adjusted = Math.min(100, high + 10)
    if (adjusted > high) critical = adjusted
    else high = Math.max(1, critical - 10)
  }
  return { high, critical, telegram, discord, enabled: notification.enabled }
}

const normalizeTooltipPosition = (position: TooltipPosition): TooltipPosition =>
  TOOLTIP_POSITIONS.includes(position) ? position : DEFAULT_SETTINGS.visual.position

const normalizeIconLayout = (layout: TrayIconLayoutSettings): TrayIconLayoutSettings => {
  const mode: IconLayoutMode = layout.mode === 'manual' ? 'manual' : 'auto'
  const bars: Record<string, number> = {}
  for (const [key, weight] of Object.entries(layout.bars)) {
    const trimmed = key.trim()
    if (trimmed && Number.isFinite(weight) && weight > 0 && BAR_PROVIDER_NAMES.has(trimmed)) {
      bars[trimmed] = weight
    }
  }
  return { mode, bars }
}

const DESCRIPTOR_BY_ID = new Map(PROVIDER_CATALOG.map((entry) => [entry.id, entry]))
const DESCRIPTOR_BY_NAME = new Map(PROVIDER_CATALOG.map((entry) => [entry.name, entry]))

export const mergeRegisteredProviders = (providers: ProviderSettings[]): ProviderSettings[] => {
  const merged: ProviderSettings[] = []
  const seenKeys = new Set<string>()
  const seenIds = new Set<string>()
  const seenNames = new Set<string>()

  for (const provider of providers) {
    const descriptor =
      (provider.id ? DESCRIPTOR_BY_ID.get(provider.id) : undefined) ??
      DESCRIPTOR_BY_NAME.get(provider.name) ??
      null
    const normalized = normalizeProvider(provider, descriptor)
    const key = normalized.id ?? normalized.name
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    if (normalized.id) seenIds.add(normalized.id)
    seenNames.add(normalized.name)
    merged.push(normalized)
  }

  for (const descriptor of PROVIDER_CATALOG) {
    if (seenIds.has(descriptor.id) || seenNames.has(descriptor.name)) continue
    merged.push({
      name: descriptor.name,
      type: descriptor.authKind,
      credential: descriptor.credentialEnvVar,
      apiKey: null,
      enabled: false,
      refreshToken: true,
      id: descriptor.id,
      startWindowAfterReset: descriptor.capabilities.warmWindow,
    })
  }

  return merged
}

const defaultSettingsWithProviders = (
  configuredProviderIds: readonly string[] = [],
): AppSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  providers: mergeRegisteredProviders([]).map((provider) =>
    provider.id !== null && configuredProviderIds.includes(provider.id)
      ? { ...provider, enabled: true }
      : provider,
  ),
})

export const normalizeSettings = (
  input: unknown,
  configuredProviderIds?: readonly string[],
): AppSettings => {
  const persisted = asRecord(input)
  if (!persisted) return defaultSettingsWithProviders(configuredProviderIds)

  const candidate: unknown = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...persisted,
    settingsRevision: 4,
  }
  const parsed = settingsSchema.safeParse(candidate)
  if (!parsed.success) return defaultSettingsWithProviders(configuredProviderIds)

  const settings = parsed.data
  return {
    ...settings,
    refresh: {
      minute:
        settings.refresh.minute > 0 && settings.refresh.minute <= REFRESH_MAX_MINUTES
          ? settings.refresh.minute
          : DEFAULT_SETTINGS.refresh.minute,
    },
    notification: normalizeNotification(settings.notification),
    visual: {
      scale: Math.min(
        VISUAL_SCALE_LIMITS.max,
        Math.max(VISUAL_SCALE_LIMITS.min, settings.visual.scale),
      ),
      position: normalizeTooltipPosition(settings.visual.position),
      iconLayout: normalizeIconLayout(settings.visual.iconLayout),
    },
    providers: mergeRegisteredProviders(settings.providers),
  }
}

export const normalizeSettingsPatch = (patch: AppSettingsPatch): AppSettingsPatch => {
  const normalized: AppSettingsPatch = { ...patch }
  if (patch.refresh !== undefined) {
    normalized.refresh = {
      minute:
        patch.refresh.minute > 0 && patch.refresh.minute <= REFRESH_MAX_MINUTES
          ? patch.refresh.minute
          : DEFAULT_SETTINGS.refresh.minute,
    }
  }
  if (patch.notification !== undefined) {
    normalized.notification = normalizeNotification({
      ...DEFAULT_SETTINGS.notification,
      ...patch.notification,
    })
  }
  if (patch.visual !== undefined) {
    normalized.visual = {
      ...patch.visual,
      scale: Math.min(
        VISUAL_SCALE_LIMITS.max,
        Math.max(VISUAL_SCALE_LIMITS.min, patch.visual.scale ?? DEFAULT_SETTINGS.visual.scale),
      ),
      position: normalizeTooltipPosition(patch.visual.position ?? DEFAULT_SETTINGS.visual.position),
      iconLayout: normalizeIconLayout(
        patch.visual.iconLayout ?? DEFAULT_SETTINGS.visual.iconLayout,
      ),
    }
  }
  if (patch.providers !== undefined) {
    normalized.providers = mergeRegisteredProviders(patch.providers)
  }
  return normalized
}

export const parsePersistedSettings = (
  input: unknown,
  configuredProviderIds?: readonly string[],
): AppSettings => normalizeSettings(input, configuredProviderIds)
