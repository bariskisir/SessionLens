import { requireProviderDescriptor } from '@shared/providers'
import type { MetricResult, UsageWindow } from '@shared/types'
import { getJsonWithKeyHeader, HttpError } from '../../net/HttpClient'
import { ApiKeyProvider } from '../core/ApiKeyProvider'
import { capitalize, resetDuration } from '../core/Formatting'
import { clampPercent, getNumber, getString, isRecord, parseEpoch } from '../core/Json'
import type { ProviderQueryContext } from '../core/Provider'

const SUBSCRIPTION_ENDPOINT = 'https://api.elevenlabs.io/v1/user/subscription'

export class ElevenLabsProvider extends ApiKeyProvider {
  public constructor() {
    super(requireProviderDescriptor('elevenlabs'))
  }

  public async query(context: ProviderQueryContext): Promise<MetricResult | null> {
    const apiKey = this.resolveApiKey(context)
    if (!apiKey) return null

    const document = await getJsonWithKeyHeader(SUBSCRIPTION_ENDPOINT, apiKey, 'xi-api-key')
    if (!isRecord(document)) {
      throw new HttpError('ElevenLabs response was not a JSON object.')
    }
    const characterCount = getNumber(document, 'character_count')
    const characterLimit = getNumber(document, 'character_limit')
    const resetUnix = getNumber(document, 'next_character_count_reset_unix')
    if (characterCount === null || characterLimit === null || resetUnix === null) {
      throw new HttpError(
        'ElevenLabs response did not contain character_count, character_limit, and next_character_count_reset_unix.',
      )
    }
    if (characterLimit <= 0) {
      throw new HttpError('ElevenLabs response contained an invalid character_limit.')
    }

    const resetTime = parseEpoch(resetUnix)
    const tier = getString(document, 'tier')
    const plan = tier && tier.trim() !== '' ? capitalize(tier.trim()) : null
    const window: UsageWindow = {
      providerId: this.id,
      providerName: this.name,
      label: 'Session',
      usedPercent: clampPercent((characterCount / characterLimit) * 100),
      resetText: resetDuration(resetTime.getTime() - context.now.getTime()),
      resetAt: resetTime.toISOString(),
    }
    return { kind: 'metric', providerId: this.id, providerName: this.name, plan, windows: [window] }
  }
}
