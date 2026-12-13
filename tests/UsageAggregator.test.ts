import { DEFAULT_SETTINGS } from '@shared/defaults'
import { requireProviderDescriptor } from '@shared/providers'
import type { AppSettings, ProviderResult } from '@shared/types'
import { describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import type { Provider } from '../src/main/providers/core/Provider'
import { UsageAggregator } from '../src/main/usage/UsageAggregator'

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

const createStubProvider = (
  id: string,
  configured: Promise<boolean> | boolean,
  queryResult: () => Promise<ProviderResult | null>,
): Provider => {
  const descriptor = requireProviderDescriptor(id)
  return {
    id: descriptor.id,
    name: descriptor.name,
    descriptor,
    isConfigured: () => configured,
    query: queryResult,
  }
}

describe('UsageAggregator', () => {
  it('preserves settings.providers display order, awaits async isConfigured, and isolates failures', async () => {
    const codex = createStubProvider('codex', Promise.resolve(false), async () => ({
      kind: 'metric',
      providerId: 'codex',
      providerName: 'Codex',
      windows: [{ providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent: 10 }],
    }))
    const claude = createStubProvider('claude', Promise.resolve(true), async () => ({
      kind: 'metric',
      providerId: 'claude',
      providerName: 'Claude',
      windows: [
        { providerId: 'claude', providerName: 'Claude', label: 'Session', usedPercent: 25 },
      ],
    }))
    const antigravity = createStubProvider('antigravity', Promise.resolve(true), async () => ({
      kind: 'metric',
      providerId: 'antigravity',
      providerName: 'Antigravity',
      windows: [
        {
          providerId: 'antigravity',
          providerName: 'Antigravity',
          label: 'Session',
          usedPercent: 5,
        },
      ],
    }))
    const broken = createStubProvider('deepseek', true, async () => {
      throw new Error('upstream down')
    })

    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      providers: [
        {
          id: 'antigravity',
          name: 'Antigravity',
          type: 'oauth',
          credential: null,
          apiKey: null,
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: true,
        },
        {
          id: 'deepseek',
          name: 'DeepSeek',
          type: 'apiKey',
          credential: 'DEEPSEEK_API_KEY',
          apiKey: 'secret',
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: false,
        },
        {
          id: 'codex',
          name: 'Codex',
          type: 'oauth',
          credential: null,
          apiKey: null,
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: true,
        },
        {
          id: 'claude',
          name: 'Claude',
          type: 'oauth',
          credential: null,
          apiKey: null,
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: true,
        },
      ],
    }

    const aggregator = new UsageAggregator([codex, claude, antigravity, broken], createLogger())
    const snapshot = await aggregator.refresh(settings)

    expect(snapshot.results.map((result) => result.providerId)).toEqual(['antigravity', 'claude'])
    expect(snapshot.windows.map((window) => window.providerId)).toEqual(['antigravity', 'claude'])
  })
})
