import { DEFAULT_SETTINGS } from '@shared/defaults'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthStore } from '../src/main/providers/core/FileAuthStore'
import { createProviderContext } from '../src/main/providers/core/Provider'
import type { ClaudeAuth } from '../src/main/providers/oauth/claude/ClaudeAuthStore'
import { ClaudeProvider } from '../src/main/providers/oauth/claude/ClaudeProvider'
import type { CodexAuth } from '../src/main/providers/oauth/codex/CodexAuthStore'
import { CodexProvider } from '../src/main/providers/oauth/codex/CodexProvider'

afterEach(() => {
  vi.unstubAllGlobals()
})

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

const urlOf = (input: string | URL | Request): string =>
  typeof input === 'string' ? input : input instanceof Request ? input.url : input.toString()

describe('Codex and Claude warm-up', () => {
  it('uses the first visible Codex model with lowest reasoning effort', async () => {
    const captured: Array<{ model: string; reasoning?: { effort: string } }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = urlOf(input)
        if (url.includes('registry.npmjs.org')) return jsonResponse({ version: '1.0.0' })
        if (url.includes('/codex/models')) {
          return jsonResponse({
            models: [
              { slug: 'hidden-model', hidden: true },
              {
                slug: 'first-codex-model',
                supported_reasoning_levels: [{ effort: 'high' }, { effort: 'low' }],
              },
              { slug: 'second-codex-model' },
            ],
          })
        }
        if (url.includes('/codex/responses')) {
          captured.push(
            JSON.parse(String(init?.body)) as { model: string; reasoning?: { effort: string } },
          )
          return new Response('', { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      }),
    )

    const store: AuthStore<CodexAuth> = {
      read: vi.fn().mockResolvedValue({
        accessToken: 'codex-token',
        accountId: 'acc-1',
        lastRefresh: new Date().toISOString(),
      }),
      save: vi.fn().mockResolvedValue(undefined),
    }
    const provider = new CodexProvider(store)
    const context = createProviderContext(DEFAULT_SETTINGS, new Date())
    const result = await provider.warmWindow({ key: 'codex:default' }, context)

    expect(result.modelId).toBe('first-codex-model')
    expect(captured).toHaveLength(1)
    expect(captured[0]?.model).toBe('first-codex-model')
    expect(captured[0]?.reasoning?.effort).toBe('low')
  })

  it('uses the first model returned by the Claude catalog', async () => {
    const capturedModels: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = urlOf(input)
        if (url.includes('/v1/models')) {
          return jsonResponse({
            data: [{ id: 'first-claude-model' }, { id: 'second-claude-model' }],
          })
        }
        if (url.includes('/v1/messages')) {
          const body = JSON.parse(String(init?.body)) as { model: string }
          capturedModels.push(body.model)
          return jsonResponse({})
        }
        return new Response('Not found', { status: 404 })
      }),
    )

    const store: AuthStore<ClaudeAuth> = {
      read: vi.fn().mockResolvedValue({
        accessToken: 'claude-token',
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      }),
      save: vi.fn().mockResolvedValue(undefined),
    }
    const provider = new ClaudeProvider(store)
    const context = createProviderContext(DEFAULT_SETTINGS, new Date())
    const result = await provider.warmWindow({ key: 'claude:default' }, context)

    expect(result.modelId).toBe('first-claude-model')
    expect(capturedModels).toEqual(['first-claude-model'])
  })
})
