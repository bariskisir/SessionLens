import { requireProviderDescriptor } from '@shared/providers'
import type { AppSettings, UsageWindow, WarmupTarget } from '@shared/types'
import { describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import type { WarmableProvider } from '../src/main/providers/core/Provider'
import { WindowWarmupService } from '../src/main/warmup/WindowWarmupService'

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

const createWarmableProvider = (
  id: string,
  warmImpl: (target: WarmupTarget) => Promise<{ modelId: string }> = async (target) => ({
    modelId: `model-for-${target.key}`,
  }),
): {
  provider: WarmableProvider
  warmWindow: ReturnType<typeof vi.fn>
  beginWarmCycle: ReturnType<typeof vi.fn>
  endWarmCycle: ReturnType<typeof vi.fn>
} => {
  const descriptor = requireProviderDescriptor(id)
  const warmWindow = vi.fn(warmImpl)
  const beginWarmCycle = vi.fn()
  const endWarmCycle = vi.fn()
  const provider: WarmableProvider = {
    id: descriptor.id,
    name: descriptor.name,
    descriptor,
    isConfigured: () => true,
    query: vi.fn().mockResolvedValue(null),
    beginWarmCycle,
    endWarmCycle,
    warmWindow,
  }
  return { provider, warmWindow, beginWarmCycle, endWarmCycle }
}

const makeSettings = (providerIds: string[], startWindowAfterReset = true): AppSettings =>
  ({
    providers: providerIds.map((id) => ({
      id,
      name: requireProviderDescriptor(id).name,
      type: 'oauth',
      credential: null,
      apiKey: null,
      enabled: true,
      refreshToken: true,
      startWindowAfterReset,
    })),
  }) as AppSettings

const makeWindow = (overrides: Partial<UsageWindow>): UsageWindow => ({
  providerId: 'codex',
  providerName: 'Codex',
  label: 'Session',
  usedPercent: 40,
  warmupTarget: { key: 'codex:default' },
  ...overrides,
})

describe('WindowWarmupService', () => {
  it('arms on first observation without sending requests', async () => {
    const { provider, warmWindow } = createWarmableProvider('codex')
    const service = new WindowWarmupService([provider], createLogger())

    await service.observe(
      [makeWindow({ usedPercent: 60, resetAt: '2026-01-01T00:00:00Z' })],
      makeSettings(['codex']),
    )

    expect(warmWindow).not.toHaveBeenCalled()
  })

  it('warms every Antigravity bucket independently and adapts dynamically when a 3rd bucket appears', async () => {
    const { provider, warmWindow, beginWarmCycle, endWarmCycle } =
      createWarmableProvider('antigravity')
    const service = new WindowWarmupService([provider], createLogger())
    const settings = makeSettings(['antigravity'])

    const geminiSession = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Session',
      subLabel: 'Gemini Pro',
      bucketId: 'gemini-pro-5h',
      usedPercent,
      resetAt: '2026-01-01T05:00:00Z',
      warmupTarget: {
        key: 'antigravity:gemini pro::gemini-pro',
        bucketId: 'gemini-pro-5h',
        groupName: 'Gemini Pro',
      },
    })
    const geminiWeekly = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Weekly',
      subLabel: 'Gemini Pro',
      bucketId: 'gemini-pro-weekly',
      usedPercent,
      resetAt: '2026-01-08T00:00:00Z',
      warmupTarget: {
        key: 'antigravity:gemini pro::gemini-pro',
        bucketId: 'gemini-pro-weekly',
        groupName: 'Gemini Pro',
      },
    })
    const thirdPartySession = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Session',
      subLabel: 'Claude and GPT',
      bucketId: '3p-5h',
      usedPercent,
      resetAt: '2026-01-01T05:00:00Z',
      warmupTarget: {
        key: 'antigravity:claude and gpt::3p',
        bucketId: '3p-5h',
        groupName: 'Claude and GPT',
      },
    })
    const flashBucket = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Session',
      subLabel: 'Gemini Flash',
      bucketId: 'gemini-flash-5h',
      usedPercent,
      resetAt: '2026-01-01T05:00:00Z',
      warmupTarget: {
        key: 'antigravity:gemini flash::gemini-flash',
        bucketId: 'gemini-flash-5h',
        groupName: 'Gemini Flash',
      },
    })

    await service.observe(
      [geminiSession(50), geminiWeekly(40), thirdPartySession(70)],
      settings,
      new Date('2026-01-01T01:00:00Z'),
    )
    expect(warmWindow).not.toHaveBeenCalled()

    await service.observe(
      [geminiSession(0), geminiWeekly(0), thirdPartySession(0)],
      settings,
      new Date('2026-01-01T05:05:00Z'),
    )
    expect(warmWindow).not.toHaveBeenCalled()

    await service.observe(
      [geminiSession(0), geminiWeekly(0), thirdPartySession(0)],
      settings,
      new Date('2026-01-01T05:06:00Z'),
    )

    expect(beginWarmCycle).toHaveBeenCalledTimes(1)
    expect(endWarmCycle).toHaveBeenCalledTimes(1)
    expect(warmWindow).toHaveBeenCalledTimes(2)
    expect(warmWindow.mock.calls.map((call) => call[0].key)).toEqual([
      'antigravity:gemini pro::gemini-pro',
      'antigravity:claude and gpt::3p',
    ])

    await service.observe(
      [geminiSession(10), geminiWeekly(10), thirdPartySession(10), flashBucket(0)],
      settings,
      new Date('2026-01-01T05:10:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(2)

    await service.observe(
      [geminiSession(10), geminiWeekly(10), thirdPartySession(10), flashBucket(0)],
      settings,
      new Date('2026-01-01T05:15:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(3)
    expect(warmWindow.mock.calls[2]?.[0].key).toBe('antigravity:gemini flash::gemini-flash')
  })

  it('isolates bucket failures so healthy buckets still warm and failed bucket retries', async () => {
    let failFirst = true
    const { provider, warmWindow } = createWarmableProvider('antigravity', async (target) => {
      if (target.key.includes('gemini') && failFirst) {
        failFirst = false
        throw new Error('temporary error')
      }
      return { modelId: `ok-${target.key}` }
    })
    const service = new WindowWarmupService([provider], createLogger())
    const settings = makeSettings(['antigravity'])

    const bucketA = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Session',
      subLabel: 'Gemini',
      bucketId: 'gemini-5h',
      usedPercent,
      warmupTarget: { key: 'antigravity:gemini', bucketId: 'gemini-5h', groupName: 'Gemini' },
    })
    const bucketB = (usedPercent: number): UsageWindow => ({
      providerId: 'antigravity',
      providerName: 'Antigravity',
      label: 'Session',
      subLabel: 'Claude and GPT',
      bucketId: '3p-5h',
      usedPercent,
      warmupTarget: {
        key: 'antigravity:3p',
        bucketId: '3p-5h',
        groupName: 'Claude and GPT',
      },
    })

    await service.observe([bucketA(60), bucketB(60)], settings)
    await service.observe([bucketA(0), bucketB(0)], settings)
    expect(warmWindow).not.toHaveBeenCalled()

    await service.observe([bucketA(0), bucketB(0)], settings)
    expect(warmWindow).toHaveBeenCalledTimes(2)

    await service.observe([bucketA(0), bucketB(0)], settings)
    expect(warmWindow).toHaveBeenCalledTimes(3)
    expect(warmWindow.mock.calls[2]?.[0].key).toBe('antigravity:gemini')
  })

  it('adopts post-warm resetAt without double-warming and re-warms when that window later expires', async () => {
    const { provider, warmWindow } = createWarmableProvider('codex')
    const service = new WindowWarmupService([provider], createLogger())
    const settings = makeSettings(['codex'])

    await service.observe(
      [makeWindow({ usedPercent: 60, resetAt: '2026-01-01T10:00:00Z' })],
      settings,
      new Date('2026-01-01T09:55:00Z'),
    )
    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: null })],
      settings,
      new Date('2026-01-01T10:05:00Z'),
    )
    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: null })],
      settings,
      new Date('2026-01-01T10:06:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(1)

    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: '2026-01-01T15:05:00Z' })],
      settings,
      new Date('2026-01-01T10:10:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(1)

    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: '2026-01-01T20:10:00Z' })],
      settings,
      new Date('2026-01-01T15:10:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(1)

    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: '2026-01-01T20:10:00Z' })],
      settings,
      new Date('2026-01-01T15:11:00Z'),
    )
    expect(warmWindow).toHaveBeenCalledTimes(2)
  })

  it('ignores a single transient reset reading that recovers on the next observation', async () => {
    const { provider, warmWindow } = createWarmableProvider('codex')
    const service = new WindowWarmupService([provider], createLogger())
    const settings = makeSettings(['codex'])

    await service.observe(
      [makeWindow({ usedPercent: 60, resetAt: '2026-01-01T10:00:00Z' })],
      settings,
      new Date('2026-01-01T09:00:00Z'),
    )
    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: '2026-01-01T15:00:00Z' })],
      settings,
      new Date('2026-01-01T09:05:00Z'),
    )
    expect(service.hasPendingConfirmation()).toBe(true)
    await service.observe(
      [makeWindow({ usedPercent: 60, resetAt: '2026-01-01T10:00:00Z' })],
      settings,
      new Date('2026-01-01T09:10:00Z'),
    )
    expect(service.hasPendingConfirmation()).toBe(false)
    expect(warmWindow).not.toHaveBeenCalled()
  })

  it('confirms an early reset that persists without waiting for the previous resetAt', async () => {
    const { provider, warmWindow } = createWarmableProvider('codex')
    const service = new WindowWarmupService([provider], createLogger())
    const settings = makeSettings(['codex'])
    const futureResetAt = '2026-01-01T20:00:00Z'

    await service.observe(
      [makeWindow({ usedPercent: 60, resetAt: futureResetAt })],
      settings,
      new Date('2026-01-01T09:00:00Z'),
    )
    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: futureResetAt })],
      settings,
      new Date('2026-01-01T09:05:00Z'),
    )
    expect(service.hasPendingConfirmation()).toBe(true)
    expect(warmWindow).not.toHaveBeenCalled()

    await service.observe(
      [makeWindow({ usedPercent: 0, resetAt: futureResetAt })],
      settings,
      new Date('2026-01-01T09:10:00Z'),
    )
    expect(service.hasPendingConfirmation()).toBe(false)
    expect(warmWindow).toHaveBeenCalledTimes(1)
  })

  it('does not warm when option is disabled or fluctuations are tiny', async () => {
    const { provider, warmWindow } = createWarmableProvider('codex')
    const service = new WindowWarmupService([provider], createLogger())

    await service.observe([makeWindow({ usedPercent: 60 })], makeSettings(['codex'], false))
    await service.observe([makeWindow({ usedPercent: 0 })], makeSettings(['codex'], false))
    expect(warmWindow).not.toHaveBeenCalled()

    await service.observe(
      [makeWindow({ usedPercent: 4.5, resetAt: '2026-01-01T00:00:00Z' })],
      makeSettings(['codex'], true),
    )
    await service.observe(
      [makeWindow({ usedPercent: 4.2, resetAt: '2026-01-01T00:00:30Z' })],
      makeSettings(['codex'], true),
    )
    expect(warmWindow).not.toHaveBeenCalled()
  })
})
