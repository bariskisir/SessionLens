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
  AppSettings,
  AppSettingsPatch,
  IconLayoutMode,
  NotificationSettings,
  ProviderDescriptor,
  ProviderSettings,
  TooltipPosition,
  TrayIconLayoutSettings,
} from '@shared/types'
import { z } from 'zod'

const telegramSettingsSchema = z.object({
  token: z.string().max(500).nullable(),
  chatId: z.union([z.string().max(128), z.number()]).transform((value) => String(value).trim()),
  enabled: z.boolean(),
})

const discordSettingsSchema = z.object({
  webhookUrl: z.string().max(2_000).nullable(),
  username: z.string().max(80),
  enabled: z.boolean(),
})

const notificationSettingsSchema = z.object({
  high: z.number().min(1).max(100),
  critical: z.number().min(1).max(100),
  telegram: telegramSettingsSchema,
  discord: discordSettingsSchema,
  enabled: z.boolean(),
})

const refreshSettingsSchema = z.object({
  minute: z.number().min(1).max(REFRESH_MAX_MINUTES),
})

const trayIconLayoutSchema = z.object({
  mode: z.enum(ICON_LAYOUT_MODES),
  bars: z.record(z.string(), z.number()),
})

const visualSettingsSchema = z.object({
  scale: z.number().min(VISUAL_SCALE_LIMITS.min).max(VISUAL_SCALE_LIMITS.max),
  position: z.enum(TOOLTIP_POSITIONS).catch('auto'),
  iconLayout: trayIconLayoutSchema,
})

const providerSettingsSchema = z.object({
  name: z.string().trim().min(1).max(100),
  type: z.enum(PROVIDER_AUTH_KINDS),
  credential: z.string().max(200).nullable(),
  apiKey: z.string().max(500).nullable(),
  enabled: z.boolean(),
  refreshToken: z.boolean(),
  id: z.string().max(100).nullable(),
  startWindowAfterReset: z.boolean().nullable(),
})

const settingsFieldsSchema = z.object({
  settingsRevision: z.literal(4),
  uiLanguage: z.enum(APP_LOCALES),
  theme: z.enum(THEME_MODES),
  accentColor: z.enum(ACCENT_COLORS),
  pageZoom: z.number().min(PAGE_ZOOM_LIMITS.min).max(PAGE_ZOOM_LIMITS.max),
  timeFormat: z.enum(TIME_FORMATS),
  startOnStartup: z.boolean(),
  alwaysOnTop: z.boolean(),
  showTrayIcon: z.boolean(),
  minimizeToTrayOnClose: z.boolean(),
  startMinimized: z.boolean(),
  autoUpdate: z.boolean(),
  telemetryEnabled: z.boolean(),
  unattendedUpdates: z.boolean(),
  logLevel: z.enum(LOG_LEVELS),
  refresh: refreshSettingsSchema,
  notification: notificationSettingsSchema,
  visual: visualSettingsSchema,
  providers: z.array(providerSettingsSchema),
})

export const settingsSchema = settingsFieldsSchema.superRefine((settings, context) => {
  if (settings.minimizeToTrayOnClose && !settings.showTrayIcon) {
    context.addIssue({
      code: 'custom',
      path: ['minimizeToTrayOnClose'],
      message: 'Minimize to tray requires the tray icon to be enabled.',
    })
  }
  if (settings.startMinimized && !settings.showTrayIcon) {
    context.addIssue({
      code: 'custom',
      path: ['startMinimized'],
      message: 'Start minimized requires the tray icon to be enabled.',
    })
  }
  if (settings.notification.high >= settings.notification.critical) {
    context.addIssue({
      code: 'custom',
      path: ['notification'],
      message: 'The high threshold must be below the critical threshold.',
    })
  }
})

export const settingsPatchSchema = settingsFieldsSchema
  .omit({ settingsRevision: true })
  .partial()
  .strict()
  .refine((patch) => Object.keys(patch).length > 0, 'At least one setting must be provided.')

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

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
