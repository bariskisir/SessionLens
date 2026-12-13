import { DEFAULT_SETTINGS } from '@shared/defaults'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthStore } from '../src/main/providers/core/FileAuthStore'
import { createProviderContext } from '../src/main/providers/core/Provider'
import type { AntigravityAuth } from '../src/main/providers/oauth/antigravity/AntigravityAuthStore'
import {
  AntigravityProvider,
  readAntigravityPlanLabel,
} from '../src/main/providers/oauth/antigravity/AntigravityProvider'

afterEach(() => {
  vi.unstubAllGlobals()
})

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const urlOf = (input: string | URL | Request): string =>
  typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString()

const threeBucketQuotaResponse = {
  groups: [
    {
      displayName: 'Gemini Pro Models',
      buckets: [
        {
          bucketId: 'gemini-pro-weekly',
          window: 'weekly',
          resetTime: new Date(Date.now() + 604_800_000).toISOString(),
          remainingFraction: 0.9,
        },
        {
          bucketId: 'gemini-pro-5h',
          window: '5h',
          resetTime: new Date(Date.now() + 18_000_000).toISOString(),
          remainingFraction: 0.8,
        },
      ],
    },
    {
      displayName: 'Gemini Flash Models',
      buckets: [
        {
          bucketId: 'gemini-flash-5h',
          window: '5h',
          resetTime: new Date(Date.now() + 18_000_000).toISOString(),
          remainingFraction: 1.0,
        },
      ],
    },
    {
      displayName: 'Claude and GPT models',
      buckets: [
        {
          bucketId: '3p-5h',
          window: '5h',
          resetTime: new Date(Date.now() + 18_000_000).toISOString(),
          remainingFraction: 0.0,
        },
      ],
    },
  ],
}

describe('readAntigravityPlanLabel', () => {
  it('maps Google AI tiers cleanly', () => {
    expect(readAntigravityPlanLabel('g1-pro-tier')).toBe('Pro')
    expect(readAntigravityPlanLabel('g1-ultra-tier')).toBe('Ultra')
    expect(readAntigravityPlanLabel('free-tier')).toBe('Free')
    expect(readAntigravityPlanLabel('standard-tier')).toBe('Standard')
    expect(readAntigravityPlanLabel('enterprise-tier')).toBe('Enterprise')
    expect(readAntigravityPlanLabel('developer-preview')).toBe('Developer')
    expect(readAntigravityPlanLabel(null)).toBeNull()
    expect(readAntigravityPlanLabel('   ')).toBeNull()
  })
})

describe('AntigravityProvider', () => {
  const validAuth: AntigravityAuth = {
    accessToken: 'valid-token',
    refreshToken: 'refresh-token',
    expiry: new Date(Date.now() + 3_600_000).toISOString(),
  }

  const createStore = (auth: AntigravityAuth | null): AuthStore<AntigravityAuth> => ({
    read: vi.fn().mockResolvedValue(auth),
    save: vi.fn().mockResolvedValue(undefined),
  })

  it('resolves paidTier over free currentTier and attaches distinct warmupTargets for all buckets', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = urlOf(input)
        if (url.includes('loadCodeAssist')) {
          return jsonResponse({
            cloudaicompanionProject: 'aicode-consumers',
            currentTier: { id: 'free-tier', name: 'Antigravity' },
            paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
          })
        }
        if (url.includes('releases/latest')) return jsonResponse({ tag_name: 'v1.0.14' })
        if (url.includes('retrieveUserQuotaSummary')) return jsonResponse(threeBucketQuotaResponse)
        return new Response('Not found', { status: 404 })
      }),
    )

    const provider = new AntigravityProvider(createStore(validAuth))
    const context = createProviderContext(DEFAULT_SETTINGS, new Date())
    const result = await provider.query(context)

    expect(result?.kind).toBe('metric')
    if (result?.kind !== 'metric') return
    expect(result.plan).toBe('Pro')
    expect(result.windows).toHaveLength(4)

    const distinctTargets = new Set(result.windows.map((window) => window.warmupTarget?.key))
    expect(distinctTargets.size).toBe(3)
    expect(result.windows[0]?.warmupTarget?.key).toBe(result.windows[1]?.warmupTarget?.key)
  })

  it('shares loadCodeAssist and fetchAvailableModels across warming 3 buckets and retries on 400/404', async () => {
    let loadCodeAssistCalls = 0
    let fetchModelsCalls = 0
    const warmedModels: string[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = urlOf(input)
        if (url.includes('loadCodeAssist')) {
          loadCodeAssistCalls += 1
          return jsonResponse({
            cloudaicompanionProject: 'proj-1',
            currentTier: { id: 'g1-pro-tier' },
          })
        }
        if (url.includes('releases/latest')) return jsonResponse({ tag_name: 'v1.0.14' })
        if (url.includes('fetchAvailableModels')) {
          fetchModelsCalls += 1
          return jsonResponse({
            models: {
              'gemini-3-pro-broken': {
                displayName: 'Gemini 3 Pro Old',
                recommended: true,
                supportsThinking: false,
              },
              'gemini-3-pro-live': {
                displayName: 'Gemini 3 Pro Live',
                recommended: true,
                supportsThinking: true,
              },
              'gemini-3-flash': {
                displayName: 'Gemini 3 Flash',
                recommended: true,
                supportsThinking: false,
              },
              'claude-sonnet-4-5': {
                displayName: 'Claude Sonnet 4.5',
                recommended: true,
                supportsThinking: true,
              },
            },
          })
        }
        if (url.includes('streamGenerateContent')) {
          const body = JSON.parse(String(init?.body)) as {
            model: string
            request: { generationConfig: Record<string, unknown> }
          }
          if (body.model === 'gemini-3-pro-broken') {
            return new Response('model not found', { status: 404 })
          }
          if (
            body.model === 'gemini-3-pro-live' &&
            'thinkingConfig' in body.request.generationConfig
          ) {
            return new Response('thinking unsupported', { status: 400 })
          }
          warmedModels.push(body.model)
          return new Response('', { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      }),
    )

    const provider = new AntigravityProvider(createStore(validAuth))
    const context = createProviderContext(DEFAULT_SETTINGS, new Date())
    provider.beginWarmCycle()
    try {
      const r1 = await provider.warmWindow(
        { key: 'antigravity:gemini pro', bucketId: 'gemini-pro-5h', groupName: 'Gemini Pro' },
        context,
      )
      const r2 = await provider.warmWindow(
        { key: 'antigravity:gemini flash', bucketId: 'gemini-flash-5h', groupName: 'Gemini Flash' },
        context,
      )
      const r3 = await provider.warmWindow(
        { key: 'antigravity:claude and gpt', bucketId: '3p-5h', groupName: 'Claude and GPT' },
        context,
      )
      expect([r1.modelId, r2.modelId, r3.modelId]).toEqual([
        'gemini-3-pro-live',
        'gemini-3-flash',
        'claude-sonnet-4-5',
      ])
    } finally {
      provider.endWarmCycle()
    }

    expect(loadCodeAssistCalls).toBe(1)
    expect(fetchModelsCalls).toBe(1)
    expect(warmedModels).toEqual(['gemini-3-pro-live', 'gemini-3-flash', 'claude-sonnet-4-5'])
  })

  it('refreshes expired OAuth tokens during warmWindow', async () => {
    const expiredAuth: AntigravityAuth = {
      accessToken: 'expired-token',
      refreshToken: 'refresh-token',
      expiry: new Date(Date.now() - 60_000).toISOString(),
    }
    const store = createStore(expiredAuth)
    let authHeaderSeen = ''

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = urlOf(input)
        if (url.includes('oauth2.googleapis.com/token')) {
          return jsonResponse({ access_token: 'fresh-token', expires_in: 3600 })
        }
        if (url.includes('loadCodeAssist')) {
          return jsonResponse({ cloudaicompanionProject: 'proj-1' })
        }
        if (url.includes('releases/latest')) return jsonResponse({ tag_name: 'v1.0.14' })
        if (url.includes('fetchAvailableModels')) {
          return jsonResponse({
            models: {
              'gemini-3-pro': { displayName: 'Gemini 3 Pro', recommended: true },
            },
          })
        }
        if (url.includes('streamGenerateContent')) {
          authHeaderSeen = new Headers(init?.headers).get('Authorization') ?? ''
          return new Response('', { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      }),
    )

    const provider = new AntigravityProvider(store)
    const context = createProviderContext(DEFAULT_SETTINGS, new Date())
    await provider.warmWindow(
      { key: 'antigravity:gemini', bucketId: 'gemini-5h', groupName: 'Gemini' },
      context,
    )

    expect(authHeaderSeen).toBe('Bearer fresh-token')
    expect(store.save).toHaveBeenCalledTimes(1)
  })
})
