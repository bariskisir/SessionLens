import type { ProviderDescriptor, ProviderResult } from '@shared/types'
import type { Provider, ProviderQueryContext } from './Provider'

export abstract class ApiKeyProvider implements Provider {
  public readonly id: string
  public readonly name: string

  public constructor(public readonly descriptor: ProviderDescriptor) {
    this.id = descriptor.id
    this.name = descriptor.name
  }

  public isConfigured(context: ProviderQueryContext): boolean {
    return this.resolveApiKey(context) !== null
  }

  public abstract query(context: ProviderQueryContext): Promise<ProviderResult | null>

  protected resolveApiKey(context: ProviderQueryContext): string | null {
    const credentialEnvVar = this.descriptor.credentialEnvVar
    if (!credentialEnvVar) return null
    const resolved = context.apiKeys.get(credentialEnvVar)
    if (resolved) return resolved
    const envValue = process.env[credentialEnvVar]
    return envValue && envValue.trim() !== '' ? envValue : null
  }
}
