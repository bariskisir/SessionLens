import { describe, expect, it } from 'vitest'
import {
  type AntigravityModel,
  deriveAntigravityPoolKey,
  parseAntigravityModels,
  rankModelsForTarget,
} from '../src/main/providers/oauth/antigravity/AntigravityModelMatcher'

const sampleCatalog: AntigravityModel[] = [
  {
    id: 'gemini-3-pro-high',
    displayName: 'Gemini 3 Pro (High)',
    recommended: true,
    supportsThinking: true,
    quotaResetAtMs: Date.parse('2026-01-01T15:00:00Z'),
    quotaRemainingFraction: 1,
  },
  {
    id: 'gemini-3-flash',
    displayName: 'Gemini 3 Flash',
    recommended: true,
    supportsThinking: true,
    quotaResetAtMs: Date.parse('2026-01-01T16:00:00Z'),
    quotaRemainingFraction: 1,
  },
  {
    id: 'claude-sonnet-4-5',
    displayName: 'Claude Sonnet 4.5',
    recommended: true,
    supportsThinking: true,
    quotaResetAtMs: Date.parse('2026-01-01T17:00:00Z'),
    quotaRemainingFraction: 1,
  },
  {
    id: 'MODEL_PLACEHOLDER_M26',
    displayName: 'Aurora Experimental',
    recommended: false,
    supportsThinking: false,
    quotaResetAtMs: Date.parse('2026-01-01T18:00:00Z'),
    quotaRemainingFraction: 1,
  },
]

describe('AntigravityModelMatcher', () => {
  it('groups time windows within the same bucket pool while separating distinct buckets', () => {
    const gemini5h = deriveAntigravityPoolKey('Gemini', 'gemini-5h', 'Session')
    const geminiWeekly = deriveAntigravityPoolKey('Gemini', 'gemini-weekly', 'Weekly')
    const thirdParty5h = deriveAntigravityPoolKey('Claude and GPT', '3p-5h', 'Session')
    const geminiPro = deriveAntigravityPoolKey('Gemini Pro', 'gemini-pro-5h', 'Session')
    const geminiFlash = deriveAntigravityPoolKey('Gemini Flash', 'gemini-flash-5h', 'Session')

    expect(gemini5h).toBe(geminiWeekly)
    expect(gemini5h).not.toBe(thirdParty5h)
    expect(geminiPro).not.toBe(geminiFlash)
    expect(geminiPro).not.toBe(thirdParty5h)
  })

  it('distinguishes Gemini Pro, Gemini Flash, and Claude & GPT across 3 buckets', () => {
    const proRanked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:gemini pro::gemini-pro',
      bucketId: 'gemini-pro-5h',
      groupName: 'Gemini Pro',
    })
    const flashRanked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:gemini flash::gemini-flash',
      bucketId: 'gemini-flash-5h',
      groupName: 'Gemini Flash',
    })
    const thirdPartyRanked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:claude and gpt::3p',
      bucketId: '3p-5h',
      groupName: 'Claude and GPT',
    })

    expect(proRanked[0]?.id).toBe('gemini-3-pro-high')
    expect(flashRanked[0]?.id).toBe('gemini-3-flash')
    expect(thirdPartyRanked[0]?.id).toBe('claude-sonnet-4-5')
  })

  it('matches future buckets with placeholder model IDs via displayName even when not recommended', () => {
    const ranked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:aurora::aurora',
      bucketId: 'aurora-5h',
      groupName: 'Aurora',
    })

    expect(ranked[0]?.id).toBe('MODEL_PLACEHOLDER_M26')
  })

  it('matches an opaque future bucket via quotaInfo resetTime and remainingFraction', () => {
    const ranked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:mystery::bucket-x',
      bucketId: 'bucket-x-5h',
      groupName: 'Partner Pool',
      resetAt: '2026-01-01T18:00:20Z',
      remainingFraction: 1,
    })

    expect(ranked[0]?.id).toBe('MODEL_PLACEHOLDER_M26')
  })

  it('prioritizes explicit modelIds reported by the quota API', () => {
    const ranked = rankModelsForTarget(sampleCatalog, {
      key: 'antigravity:custom',
      bucketId: 'custom-5h',
      groupName: 'Custom',
      modelIds: ['gemini-3-flash'],
    })

    expect(ranked[0]?.id).toBe('gemini-3-flash')
  })

  it('parses fetchAvailableModels while excluding internal models and keeping quotaInfo', () => {
    const models = parseAntigravityModels({
      models: {
        'internal-model': { displayName: 'Internal', isInternal: true, recommended: true },
        'gemini-4-neon': {
          displayName: 'Gemini 4 Neon',
          recommended: true,
          supportsThinking: true,
          quotaInfo: {
            resetTime: '2026-01-01T20:00:00Z',
            remainingFraction: 0.75,
          },
        },
      },
    })

    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({
      id: 'gemini-4-neon',
      displayName: 'Gemini 4 Neon',
      recommended: true,
      supportsThinking: true,
      quotaRemainingFraction: 0.75,
    })
    expect(models[0]?.quotaResetAtMs).toBe(Date.parse('2026-01-01T20:00:00Z'))
  })
})
