import type { ProviderDescriptor } from './types'

export const PROVIDER_CATALOG: readonly ProviderDescriptor[] = [
  {
    id: 'codex',
    name: 'Codex',
    displayOrder: 0,
    settingsOrder: 0,
    authKind: 'oauth',
    credentialEnvVar: null,
    iconKey: 'openai',
    capabilities: { barProvider: true, warmWindow: true },
  },
  {
    id: 'claude',
    name: 'Claude',
    displayOrder: 10,
    settingsOrder: 1,
    authKind: 'oauth',
    credentialEnvVar: null,
    iconKey: 'claude',
    capabilities: { barProvider: true, warmWindow: true },
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    displayOrder: 5,
    settingsOrder: 2,
    authKind: 'oauth',
    credentialEnvVar: null,
    iconKey: 'antigravity',
    capabilities: { barProvider: true, warmWindow: true },
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    displayOrder: 100,
    settingsOrder: 3,
    authKind: 'apiKey',
    credentialEnvVar: 'DEEPSEEK_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    displayOrder: 110,
    settingsOrder: 4,
    authKind: 'apiKey',
    credentialEnvVar: 'OPENROUTER_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'commandcode',
    name: 'Command Code',
    displayOrder: 6,
    settingsOrder: 5,
    authKind: 'apiKey',
    credentialEnvVar: 'COMMANDCODE_API_KEY',
    iconKey: 'commandcode',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'copilot',
    name: 'Copilot',
    displayOrder: 5,
    settingsOrder: 12,
    authKind: 'apiKey',
    credentialEnvVar: 'COPILOT_API_KEY',
    iconKey: 'copilot',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'warp',
    name: 'Warp',
    displayOrder: 13,
    settingsOrder: 15,
    authKind: 'apiKey',
    credentialEnvVar: 'WARP_API_KEY',
    iconKey: 'warp',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'synthetic',
    name: 'Synthetic',
    displayOrder: 15,
    settingsOrder: 17,
    authKind: 'apiKey',
    credentialEnvVar: 'SYNTHETIC_API_KEY',
    iconKey: 'synthetic',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'chutes',
    name: 'Chutes',
    displayOrder: 17,
    settingsOrder: 18,
    authKind: 'apiKey',
    credentialEnvVar: 'CHUTES_API_KEY',
    iconKey: 'chutes',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'zai',
    name: 'Zai',
    displayOrder: 19,
    settingsOrder: 16,
    authKind: 'apiKey',
    credentialEnvVar: 'ZAI_API_KEY',
    iconKey: 'zai',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    displayOrder: 20,
    settingsOrder: 8,
    authKind: 'apiKey',
    credentialEnvVar: 'ELEVENLABS_API_KEY',
    iconKey: 'elevenlabs',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'alibaba',
    name: 'Alibaba',
    displayOrder: 23,
    settingsOrder: 21,
    authKind: 'apiKey',
    credentialEnvVar: 'ALIBABA_API_KEY',
    iconKey: 'alibaba',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    displayOrder: 25,
    settingsOrder: 19,
    authKind: 'apiKey',
    credentialEnvVar: 'MINIMAX_API_KEY',
    iconKey: 'minimax',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'kilo',
    name: 'Kilo',
    displayOrder: 30,
    settingsOrder: 9,
    authKind: 'apiKey',
    credentialEnvVar: 'KILO_API_KEY',
    iconKey: 'kilo',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'codebuff',
    name: 'Codebuff',
    displayOrder: 40,
    settingsOrder: 22,
    authKind: 'apiKey',
    credentialEnvVar: 'CODEBUFF_API_KEY',
    iconKey: 'codebuff',
    capabilities: { barProvider: true, warmWindow: false },
  },
  {
    id: 'openai',
    name: 'OpenAI',
    displayOrder: 105,
    settingsOrder: 10,
    authKind: 'apiKey',
    credentialEnvVar: 'OPENAI_API_KEY',
    iconKey: 'openai',
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'venice',
    name: 'Venice',
    displayOrder: 108,
    settingsOrder: 11,
    authKind: 'apiKey',
    credentialEnvVar: 'VENICE_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'zenmux',
    name: 'ZenMux',
    displayOrder: 111,
    settingsOrder: 6,
    authKind: 'apiKey',
    credentialEnvVar: 'ZENMUX_MANAGEMENT_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'crof',
    name: 'Crof',
    displayOrder: 112,
    settingsOrder: 13,
    authKind: 'apiKey',
    credentialEnvVar: 'CROF_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'moonshot',
    name: 'Moonshot (Kimi)',
    displayOrder: 115,
    settingsOrder: 7,
    authKind: 'apiKey',
    credentialEnvVar: 'MOONSHOT_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'poe',
    name: 'Poe',
    displayOrder: 118,
    settingsOrder: 20,
    authKind: 'apiKey',
    credentialEnvVar: 'POE_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'deepgram',
    name: 'Deepgram',
    displayOrder: 120,
    settingsOrder: 14,
    authKind: 'apiKey',
    credentialEnvVar: 'DEEPGRAM_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
  {
    id: 'refuseless',
    name: 'Refuseless',
    displayOrder: 121,
    settingsOrder: 23,
    authKind: 'apiKey',
    credentialEnvVar: 'REFUSELESS_API_KEY',
    iconKey: null,
    capabilities: { barProvider: false, warmWindow: false },
  },
] as const

const normalizeLookupKey = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, '')

const descriptorById = new Map<string, ProviderDescriptor>(
  PROVIDER_CATALOG.map((descriptor) => [descriptor.id, descriptor]),
)

const descriptorByLookup = new Map<string, ProviderDescriptor>()
for (const descriptor of PROVIDER_CATALOG) {
  descriptorByLookup.set(descriptor.id, descriptor)
  descriptorByLookup.set(normalizeLookupKey(descriptor.name), descriptor)
}

export const BAR_PROVIDER_DESCRIPTORS: readonly ProviderDescriptor[] = PROVIDER_CATALOG.filter(
  (descriptor) => descriptor.capabilities.barProvider,
)

export const BAR_PROVIDER_NAMES = new Set(
  BAR_PROVIDER_DESCRIPTORS.map((descriptor) => descriptor.name),
)

export const WARMUP_PROVIDER_IDS = new Set(
  PROVIDER_CATALOG.filter((descriptor) => descriptor.capabilities.warmWindow).map(
    (descriptor) => descriptor.id,
  ),
)

export const getProviderDescriptor = (idOrName: string): ProviderDescriptor | undefined =>
  descriptorById.get(idOrName) ?? descriptorByLookup.get(normalizeLookupKey(idOrName))

export const requireProviderDescriptor = (id: string): ProviderDescriptor => {
  const found = descriptorById.get(id)
  if (!found) throw new Error(`Missing provider descriptor for "${id}".`)
  return found
}

export const resolveProviderIconKey = (idOrName: string): string | null =>
  getProviderDescriptor(idOrName)?.iconKey ?? null
