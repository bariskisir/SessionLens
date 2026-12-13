import type { MetricResult, ProviderDescriptor, ProviderResult } from '@shared/types'
import type { AuthStore } from './FileAuthStore'
import { executeOAuthFlow } from './OAuthFlow'
import type { Provider, ProviderQueryContext } from './Provider'

export abstract class OAuthProvider<TAuth extends { accessToken: string }> implements Provider {
  public readonly id: string
  public readonly name: string

  public constructor(public readonly descriptor: ProviderDescriptor) {
    this.id = descriptor.id
    this.name = descriptor.name
  }

  public async isConfigured(): Promise<boolean> {
    const auth = await this.getAuthStore().read()
    return auth?.accessToken != null
  }

  public async query(context: ProviderQueryContext): Promise<ProviderResult | null> {
    const executed = await this.executeAuthenticated(context, (auth) =>
      this.fetchUsage(auth, context.now),
    )
    if (!executed) return null
    return this.buildResult(executed.result, executed.auth, context.now)
  }

  protected async executeAuthenticated<TResult>(
    context: ProviderQueryContext,
    operation: (auth: TAuth) => Promise<TResult>,
  ): Promise<{ auth: TAuth; result: TResult } | null> {
    const auth = await this.getAuthStore().read()
    if (!auth) return null

    const allowRefresh =
      context.refreshTokenMap.get(this.id) ??
      context.refreshTokenMap.get(this.name.toLowerCase()) ??
      true

    return executeOAuthFlow({
      auth,
      allowRefresh,
      readLatestAuth: () => this.getAuthStore().read(),
      shouldRefresh: (value) => this.shouldRefresh(value, context.now),
      refresh: async (value) => {
        const refreshed = await this.refreshAuth(value, context.now)
        try {
          await this.getAuthStore().save(refreshed)
        } catch {
          return refreshed
        }
        return refreshed
      },
      execute: operation,
    })
  }

  protected abstract getAuthStore(): AuthStore<TAuth>

  protected abstract shouldRefresh(auth: TAuth, now: Date): boolean

  protected abstract refreshAuth(auth: TAuth, now: Date): Promise<TAuth>

  protected abstract fetchUsage(auth: TAuth, now: Date): Promise<unknown>

  protected abstract buildResult(raw: unknown, auth: TAuth, now: Date): MetricResult | null
}
