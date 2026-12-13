import { DEFAULT_SETTINGS } from '@shared/defaults'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getJsonWithBearer, HttpError, httpFetch } from '../src/main/net/HttpClient'
import { RefuselessProvider } from '../src/main/providers/apiKey/RefuselessProvider'
import { WarpProvider } from '../src/main/providers/apiKey/WarpProvider'
import { createProviderContext } from '../src/main/providers/core/Provider'

afterEach(() => {
  vi.unstubAllGlobals()
})

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

describe('HttpClient', () => {
  it('falls back to globalThis.fetch outside Electron and wraps non-ok responses in HttpError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('unauthorized', { status: 401 })),
    )

    const raw = await httpFetch('https://example.test/ping')
    expect(raw.status).toBe(401)

    await expect(getJsonWithBearer('https://example.test/data', 'key')).rejects.toThrow(HttpError)
  })
})

describe('RefuselessProvider', () => {
  it('formats currency units cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ balance: 12.5, unit: 'EUR' })),
    )

    const provider = new RefuselessProvider()
    const settings = {
      ...DEFAULT_SETTINGS,
      providers: [
        {
          id: 'refuseless',
          name: 'Refuseless',
          type: 'apiKey' as const,
          credential: 'REFUSELESS_API_KEY',
          apiKey: 'secret',
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: false,
        },
      ],
    }
    const result = await provider.query(createProviderContext(settings, new Date()))
    expect(result).toEqual({
      kind: 'balance',
      providerId: 'refuseless',
      providerName: 'Refuseless',
      balanceText: '€12.50',
      usdAmount: null,
      cnyAmount: null,
    })
  })
})

describe('WarpProvider', () => {
  it('reads nested requestLimitInfo and bonus grants from GraphQL response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: {
            user: {
              user: {
                requestLimitInfo: {
                  isUnlimited: false,
                  requestLimit: 500,
                  requestsUsedSinceLastRefresh: 125,
                  nextRefreshTime: new Date(Date.now() + 7_200_000).toISOString(),
                },
                bonusGrants: [{ requestCreditsGranted: 100, requestCreditsRemaining: 40 }],
              },
            },
          },
        }),
      ),
    )

    const provider = new WarpProvider()
    const settings = {
      ...DEFAULT_SETTINGS,
      providers: [
        {
          id: 'warp',
          name: 'Warp',
          type: 'apiKey' as const,
          credential: 'WARP_API_KEY',
          apiKey: 'warp-key',
          enabled: true,
          refreshToken: true,
          startWindowAfterReset: false,
        },
      ],
    }
    const result = await provider.query(createProviderContext(settings, new Date()))
    expect(result?.kind).toBe('metric')
    if (result?.kind !== 'metric') return
    expect(result.plan).toBe('+40/100 bonus')
    expect(result.windows[0]?.usedPercent).toBe(25)
  })
})
