import { randomUUID } from 'node:crypto'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AppLocale } from '@shared/types'
import { httpFetch } from '../net/HttpClient'

const APPLICATION_INSIGHTS_CONNECTION_STRING =
  'InstrumentationKey=57d6037c-32f2-4e33-8afc-9bca358e1edc;IngestionEndpoint=https://northeurope-2.in.applicationinsights.azure.com/;LiveEndpoint=https://northeurope.livediagnostics.monitor.azure.com/;ApplicationId=ff3ae8d8-26c5-4100-ab92-7eb53497d2bf'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const parseTelemetryIdentity = (input: unknown): { revision: 1; installationId: string } | null => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (
    record.revision !== 1 ||
    typeof record.installationId !== 'string' ||
    !UUID_PATTERN.test(record.installationId)
  ) {
    return null
  }
  return { revision: 1, installationId: record.installationId }
}

export interface StartupTelemetry {
  appName: string
  enabled: boolean
  version: string
  platform: NodeJS.Platform
  locale: AppLocale
}

interface ApplicationInsightsConnection {
  instrumentationKey: string
  ingestionUrl: string
}

type TelemetryFetcher = typeof fetch

const parseConnectionString = (connectionString: string): ApplicationInsightsConnection => {
  const fields = new Map(
    connectionString
      .split(';')
      .filter(Boolean)
      .map((entry) => {
        const separator = entry.indexOf('=')
        if (separator === -1) return [entry, ''] as const
        return [entry.slice(0, separator), entry.slice(separator + 1)] as const
      }),
  )
  const instrumentationKey = fields.get('InstrumentationKey')
  const ingestionEndpoint = fields.get('IngestionEndpoint')
  if (!instrumentationKey || !ingestionEndpoint) {
    throw new Error('Application Insights connection string is invalid.')
  }
  return {
    instrumentationKey,
    ingestionUrl: new URL('v2/track', ingestionEndpoint).toString(),
  }
}

const APPLICATION_INSIGHTS = parseConnectionString(APPLICATION_INSIGHTS_CONNECTION_STRING)

export class TelemetryService {
  private readonly identityPath: string
  private startupTracked = false

  public constructor(
    dataRoot: string,
    private readonly fetcher: TelemetryFetcher = httpFetch,
  ) {
    this.identityPath = join(dataRoot, 'telemetry.json')
  }

  public async trackStartup(input: StartupTelemetry): Promise<void> {
    if (!input.enabled || this.startupTracked) return
    this.startupTracked = true

    const installationId = await this.loadInstallationId()
    const response = await this.fetcher(APPLICATION_INSIGHTS.ingestionUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: `Microsoft.ApplicationInsights.${APPLICATION_INSIGHTS.instrumentationKey.replaceAll('-', '')}.Event`,
        time: new Date().toISOString(),
        iKey: APPLICATION_INSIGHTS.instrumentationKey,
        tags: {
          'ai.application.ver': input.version,
          'ai.user.id': installationId,
        },
        data: {
          baseType: 'EventData',
          baseData: {
            ver: 2,
            name: 'app.startup',
            properties: {
              appName: input.appName,
              version: input.version,
              platform: input.platform,
              locale: input.locale,
            },
          },
        },
      }),
    })
    await response.body?.cancel().catch(() => undefined)
    if (!response.ok) {
      throw new Error(`Application Insights ingestion failed with HTTP ${response.status}.`)
    }
  }

  private async loadInstallationId(): Promise<string> {
    try {
      const persisted = parseTelemetryIdentity(
        JSON.parse(await readFile(this.identityPath, 'utf8')) as unknown,
      )
      if (persisted) return persisted.installationId
    } catch {
      // Missing or corrupted telemetry identity file; regenerate below.
    }
    const identity = { revision: 1 as const, installationId: randomUUID() }
    const temporaryPath = `${this.identityPath}.${randomUUID()}.tmp`
    try {
      await writeFile(temporaryPath, `${JSON.stringify(identity, null, 2)}\n`, 'utf8')
      await rename(temporaryPath, this.identityPath)
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined)
      throw error
    }
    return identity.installationId
  }
}
