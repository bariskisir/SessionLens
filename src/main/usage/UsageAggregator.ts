import type { AppSettings, ProviderResult, UsageSnapshot } from '@shared/types'
import type { AppLogger } from '../logging/Logger'
import { createProviderContext, type Provider } from '../providers/core/Provider'

const PROVIDER_TIMEOUT_MS = 45_000

export class UsageAggregator {
  private readonly providersById: Map<string, Provider>

  public constructor(
    private readonly providers: readonly Provider[],
    private readonly logger: AppLogger,
  ) {
    this.providersById = new Map(providers.map((provider) => [provider.id, provider]))
  }

  public async refresh(settings: AppSettings, now: Date = new Date()): Promise<UsageSnapshot> {
    const context = createProviderContext(settings, now)
    const orderedEnabled: Provider[] = []
    const seen = new Set<string>()

    for (const configured of settings.providers) {
      if (!configured.enabled) continue
      const key = (configured.id ?? configured.name).toLowerCase()
      const provider =
        this.providersById.get(key) ??
        this.providers.find((candidate) => candidate.name.toLowerCase() === key)
      if (!provider || seen.has(provider.id)) continue
      seen.add(provider.id)
      orderedEnabled.push(provider)
    }

    const availability = await Promise.all(
      orderedEnabled.map(async (provider) => {
        try {
          return (await provider.isConfigured(context)) ? provider : null
        } catch (error) {
          this.logger.warn('UsageAggregator', 'Provider configuration check failed.', {
            provider: provider.name,
            error: error instanceof Error ? error.message : String(error),
          })
          return null
        }
      }),
    )

    const selected = availability.filter((provider): provider is Provider => provider !== null)

    this.logger.info('UsageAggregator', 'Provider selection completed.', {
      registered: settings.providers.length,
      configured: selected.length,
    })

    const outcomes = await Promise.allSettled(
      selected.map(async (provider) => {
        let timeoutId: ReturnType<typeof setTimeout> | undefined
        const timeout = new Promise<null>((resolve) => {
          timeoutId = setTimeout(() => resolve(null), PROVIDER_TIMEOUT_MS)
        })
        try {
          return await Promise.race([provider.query(context), timeout])
        } finally {
          if (timeoutId !== undefined) clearTimeout(timeoutId)
        }
      }),
    )

    const results: ProviderResult[] = []
    for (let i = 0; i < outcomes.length; i++) {
      const outcome = outcomes[i]
      const providerName = selected[i]?.name ?? 'unknown'
      if (!outcome) continue
      if (outcome.status === 'fulfilled' && outcome.value !== null) {
        results.push(outcome.value)
      } else if (outcome.status === 'rejected') {
        this.logger.warn('UsageAggregator', 'Provider query failed.', {
          provider: providerName,
          error: outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
        })
      }
    }

    const windows = results.flatMap((result) => (result.kind === 'metric' ? result.windows : []))
    return { results, windows }
  }
}
