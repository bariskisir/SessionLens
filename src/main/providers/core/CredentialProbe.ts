import { PROVIDER_CATALOG } from '@shared/providers'
import { AntigravityAuthStore } from '../oauth/antigravity/AntigravityAuthStore'
import { ClaudeAuthStore } from '../oauth/claude/ClaudeAuthStore'
import { CodexAuthStore } from '../oauth/codex/CodexAuthStore'

export const probeConfiguredProviderIds = async (): Promise<string[]> => {
  const configured = new Set<string>()

  const [codexAuth, claudeAuth, antigravityAuth] = await Promise.all([
    new CodexAuthStore().read(),
    new ClaudeAuthStore().read(),
    new AntigravityAuthStore().read(),
  ])
  if (codexAuth) configured.add('codex')
  if (claudeAuth) configured.add('claude')
  if (antigravityAuth) configured.add('antigravity')

  for (const descriptor of PROVIDER_CATALOG) {
    if (descriptor.authKind !== 'apiKey' || !descriptor.credentialEnvVar) continue
    const envValue = process.env[descriptor.credentialEnvVar]
    if (typeof envValue === 'string' && envValue.trim() !== '') configured.add(descriptor.id)
  }

  return [...configured]
}
