import { randomUUID } from 'node:crypto'
import { arch, platform } from 'node:os'
import {
  getJsonWithHeaders,
  HttpError,
  postFormJson,
  postJsonWithHeaders,
  sendAndDrain,
} from '../../../net/HttpClient'
import { getNumber, getRecord, getString, isRecord } from '../../core/Json'
import type { AntigravityAuth } from './AntigravityAuthStore'
import { type AntigravityModel, parseAntigravityModels } from './AntigravityModelMatcher'

const BASE_ENDPOINT = 'https://daily-cloudcode-pa.googleapis.com'
const LOAD_CODE_ASSIST_ENDPOINT = `${BASE_ENDPOINT}/v1internal:loadCodeAssist`
const QUOTA_ENDPOINT = `${BASE_ENDPOINT}/v1internal:retrieveUserQuotaSummary`
const MODELS_ENDPOINT = `${BASE_ENDPOINT}/v1internal:fetchAvailableModels`
const STREAM_GENERATE_ENDPOINT = `${BASE_ENDPOINT}/v1internal:streamGenerateContent?alt=sse`
const TOKEN_REFRESH_ENDPOINT = 'https://oauth2.googleapis.com/token'
const GITHUB_RELEASES_ENDPOINT =
  'https://api.github.com/repos/google-antigravity/antigravity-cli/releases/latest'
const OAUTH_CLIENT_ID = '1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com'
const OAUTH_CLIENT_SECRET = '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'
const DEFAULT_CLI_VERSION = '1.0.14'
const USER_AGENT_PREFIX = 'antigravity/cli'
const MODEL_CATALOG_TTL_MS = 60_000

const osType = (): string => {
  switch (platform()) {
    case 'win32':
      return 'windows'
    case 'darwin':
      return 'darwin'
    default:
      return 'linux'
  }
}

const cpuArch = (): string => {
  switch (arch()) {
    case 'x64':
      return 'amd64'
    case 'arm64':
      return 'arm64'
    case 'ia32':
      return '386'
    case 'arm':
      return 'arm'
    default:
      return arch()
  }
}

export class AntigravityClient {
  private cachedAccessToken: string | null = null
  private cachedProjectId: string | null = null
  private cachedTierId: string | null = null
  private cachedCliVersion: string | null = null
  private cachedModels: {
    accessToken: string
    models: AntigravityModel[]
    expiresAt: number
  } | null = null
  private modelsEvictionTimer: ReturnType<typeof setTimeout> | null = null
  private warmCycleActive = false

  public getTierId(): string | null {
    return this.cachedTierId
  }

  public beginWarmCycle(): void {
    this.warmCycleActive = true
    this.clearCachedModels()
  }

  public endWarmCycle(): void {
    this.warmCycleActive = false
    this.clearCachedModels()
  }

  private clearCachedModels(): void {
    this.cachedModels = null
    if (this.modelsEvictionTimer) {
      clearTimeout(this.modelsEvictionTimer)
      this.modelsEvictionTimer = null
    }
  }

  public async refreshToken(auth: AntigravityAuth, now: Date): Promise<AntigravityAuth> {
    if (!auth.refreshToken) return auth
    const body = new URLSearchParams({
      client_id: OAUTH_CLIENT_ID,
      client_secret: OAUTH_CLIENT_SECRET,
      refresh_token: auth.refreshToken,
      grant_type: 'refresh_token',
    })
    const document = await postFormJson(TOKEN_REFRESH_ENDPOINT, body)
    const newAccessToken = getString(document, 'access_token')
    if (!newAccessToken) {
      throw new HttpError('Antigravity token refresh response did not include an access token.')
    }
    const expiresIn = getNumber(document, 'expires_in')
    const expiry = expiresIn !== null ? new Date(now.getTime() + expiresIn * 1_000) : null
    return {
      accessToken: newAccessToken,
      refreshToken: getString(document, 'refresh_token') ?? auth.refreshToken,
      expiry: expiry ? expiry.toISOString() : auth.expiry,
      idToken: getString(document, 'id_token') ?? auth.idToken,
    }
  }

  public async fetchQuotaSummary(auth: AntigravityAuth): Promise<Record<string, unknown>> {
    const projectId = await this.ensureInitialized(auth)
    const document = await postJsonWithHeaders(
      QUOTA_ENDPOINT,
      { project: projectId },
      this.headers(auth.accessToken),
    )
    if (!isRecord(document)) {
      throw new HttpError('Antigravity quota response was not a JSON object.')
    }
    return document
  }

  public async fetchModels(auth: AntigravityAuth): Promise<AntigravityModel[]> {
    const now = Date.now()
    if (
      this.cachedModels &&
      this.cachedModels.accessToken === auth.accessToken &&
      (this.warmCycleActive || this.cachedModels.expiresAt > now)
    ) {
      return this.cachedModels.models
    }
    const projectId = await this.ensureInitialized(auth)
    const document = await postJsonWithHeaders(
      MODELS_ENDPOINT,
      { project: projectId },
      this.headers(auth.accessToken),
    )
    if (!isRecord(document)) {
      throw new HttpError('Antigravity models response was not a JSON object.')
    }
    const models = parseAntigravityModels(document)
    this.clearCachedModels()
    this.cachedModels = {
      accessToken: auth.accessToken,
      models,
      expiresAt: now + MODEL_CATALOG_TTL_MS,
    }
    if (!this.warmCycleActive) {
      this.modelsEvictionTimer = setTimeout(() => {
        this.modelsEvictionTimer = null
        if (!this.warmCycleActive) this.cachedModels = null
      }, MODEL_CATALOG_TTL_MS)
      this.modelsEvictionTimer.unref?.()
    }
    return models
  }

  public async sendWarmupPrompt(auth: AntigravityAuth, model: AntigravityModel): Promise<void> {
    const projectId = await this.ensureInitialized(auth)
    const requestId = `sessionlens-${randomUUID().replace(/-/g, '')}`
    let withThinking = model.supportsThinking

    for (;;) {
      const generationConfig = withThinking
        ? { thinkingConfig: { includeThoughts: false, thinkingBudget: 0 } }
        : {}
      const payload = {
        project: projectId,
        requestId,
        request: {
          contents: [{ role: 'user', parts: [{ text: '2+2' }] }],
          generationConfig,
          sessionId: `-${Date.now()}`,
        },
        model: model.id,
        userAgent: 'antigravity',
        requestType: 'checkpoint',
      }

      try {
        await sendAndDrain(
          'POST',
          STREAM_GENERATE_ENDPOINT,
          payload,
          this.headers(auth.accessToken),
          'Antigravity window start',
        )
        return
      } catch (error) {
        const isBadRequest =
          error instanceof HttpError &&
          (error.statusCode === 400 || error.message.includes('HTTP 400'))
        if (isBadRequest && withThinking) {
          withThinking = false
          continue
        }
        throw error
      }
    }
  }

  private async ensureInitialized(auth: AntigravityAuth): Promise<string> {
    if (this.cachedProjectId !== null && this.cachedAccessToken === auth.accessToken) {
      return this.cachedProjectId
    }
    const [project, version] = await Promise.all([
      this.fetchProject(auth),
      this.cachedCliVersion ? Promise.resolve(this.cachedCliVersion) : this.fetchLatestCliVersion(),
    ])
    this.cachedAccessToken = auth.accessToken
    this.cachedProjectId = project.projectId
    this.cachedTierId = project.tierId
    this.cachedCliVersion = version
    return project.projectId
  }

  private async fetchProject(
    auth: AntigravityAuth,
  ): Promise<{ projectId: string; tierId: string | null }> {
    const document = await postJsonWithHeaders(
      LOAD_CODE_ASSIST_ENDPOINT,
      { metadata: { ideType: 'ANTIGRAVITY' } },
      this.headers(auth.accessToken),
    )
    if (!isRecord(document)) {
      throw new HttpError('Antigravity loadCodeAssist response was not a JSON object.')
    }
    const projectId = getString(document, 'cloudaicompanionProject')
    if (!projectId || projectId.trim() === '') {
      throw new HttpError(
        'Antigravity loadCodeAssist response did not contain cloudaicompanionProject.',
      )
    }
    const paidTier = getRecord(document, 'paidTier')
    const currentTier = getRecord(document, 'currentTier')
    const paidTierId = paidTier ? (getString(paidTier, 'id') ?? getString(paidTier, 'name')) : null
    const currentTierId = currentTier
      ? (getString(currentTier, 'id') ?? getString(currentTier, 'name'))
      : null
    return { projectId, tierId: paidTierId ?? currentTierId }
  }

  private async fetchLatestCliVersion(): Promise<string> {
    try {
      const document = await getJsonWithHeaders(GITHUB_RELEASES_ENDPOINT, {
        Accept: 'application/json',
        'User-Agent': 'SessionLens',
      })
      if (isRecord(document)) {
        const tagName = getString(document, 'tag_name')
        if (tagName && tagName.trim() !== '') {
          return tagName.startsWith('v') ? tagName.slice(1) : tagName
        }
      }
    } catch {
      return DEFAULT_CLI_VERSION
    }
    return DEFAULT_CLI_VERSION
  }

  private headers(accessToken: string): Record<string, string> {
    const version = this.cachedCliVersion ?? DEFAULT_CLI_VERSION
    return {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': `${USER_AGENT_PREFIX}/${version} (aidev_client; os_type=${osType()}; arch=${cpuArch()})`,
    }
  }
}
