import type { AppSettings, ProviderDescriptor, ProviderResult, WarmupTarget } from '@shared/types'

export interface ProviderQueryContext {
  now: Date
  apiKeys: Map<string, string>
  refreshTokenMap: Map<string, boolean>
}

export interface ProviderWarmupResult {
  modelId: string
}

export interface Provider {
  readonly id: string
  readonly name: string
  readonly descriptor: ProviderDescriptor
  isConfigured(context: ProviderQueryContext): Promise<boolean> | boolean
  query(context: ProviderQueryContext): Promise<ProviderResult | null>
}

export interface WarmableProvider extends Provider {
  beginWarmCycle?(): void
  endWarmCycle?(): void
  warmWindow(target: WarmupTarget, context: ProviderQueryContext): Promise<ProviderWarmupResult>
}

export const isWarmableProvider = (provider: Provider): provider is WarmableProvider =>
  provider.descriptor.capabilities.warmWindow &&
  typeof (provider as Partial<WarmableProvider>).warmWindow === 'function'

const resolveApiKey = (
  settingsValue: string | null | undefined,
  environmentVariableName: string,
): string | null => {
  if (settingsValue && settingsValue.trim() !== '') return settingsValue.trim()
  const envValue = process.env[environmentVariableName]
  return envValue && envValue.trim() !== '' ? envValue : null
}

export const createProviderContext = (settings: AppSettings, now: Date): ProviderQueryContext => {
  const apiKeys = new Map<string, string>()
  const refreshTokenMap = new Map<string, boolean>()

  for (const provider of settings.providers) {
    refreshTokenMap.set(provider.name.toLowerCase(), provider.refreshToken)
    if (provider.id) refreshTokenMap.set(provider.id.toLowerCase(), provider.refreshToken)
    if (provider.type !== 'apiKey' || !provider.credential) continue
    const resolved = resolveApiKey(provider.apiKey, provider.credential)
    if (resolved) apiKeys.set(provider.credential, resolved)
  }

  return { now, apiKeys, refreshTokenMap }
}
