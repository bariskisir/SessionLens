import { createHash } from 'node:crypto'
import { mkdir, open, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { APP_NAME, APP_REPO } from '@shared/appInfo'
import { httpFetch } from '../net/HttpClient'

const RELEASES_API_URL = `https://api.github.com/repos/${APP_REPO}/releases/latest`
const GITHUB_ORIGIN = 'https://github.com'
const RELEASE_DOWNLOAD_PATH_PREFIX = `/${APP_REPO}/releases/download/`
const RELEASE_CACHE_DURATION_MS = 5 * 60 * 1_000
const REQUEST_TIMEOUT_MS = 10 * 60 * 1_000

const isValidUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

interface RawReleaseAsset {
  name: string
  browser_download_url: string
  size: number
  digest?: string | null
}

interface RawRelease {
  tag_name: string
  name: string | null
  body: string | null
  html_url: string
  draft: boolean
  prerelease: boolean
  assets: RawReleaseAsset[]
}

const parseRawReleaseAsset = (input: unknown): RawReleaseAsset => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('GitHub release asset is not an object.')
  }
  const record = input as Record<string, unknown>
  if (typeof record.name !== 'string' || record.name.length === 0) {
    throw new Error('GitHub release asset is missing a valid name.')
  }
  if (!isValidUrl(record.browser_download_url)) {
    throw new Error('GitHub release asset is missing a valid download URL.')
  }
  if (typeof record.size !== 'number' || !Number.isInteger(record.size) || record.size <= 0) {
    throw new Error('GitHub release asset is missing a valid size.')
  }
  if (record.digest !== undefined && record.digest !== null && typeof record.digest !== 'string') {
    throw new Error('GitHub release asset has an invalid digest.')
  }
  return {
    name: record.name,
    browser_download_url: record.browser_download_url,
    size: record.size,
    ...(record.digest !== undefined ? { digest: record.digest } : {}),
  }
}

const parseRawRelease = (input: unknown): RawRelease => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('GitHub release response is not an object.')
  }
  const record = input as Record<string, unknown>
  if (typeof record.tag_name !== 'string' || record.tag_name.length === 0) {
    throw new Error('GitHub release is missing tag_name.')
  }
  if (record.name !== null && typeof record.name !== 'string') {
    throw new Error('GitHub release has an invalid name.')
  }
  if (record.body !== null && typeof record.body !== 'string') {
    throw new Error('GitHub release has an invalid body.')
  }
  if (!isValidUrl(record.html_url)) {
    throw new Error('GitHub release is missing a valid html_url.')
  }
  if (typeof record.draft !== 'boolean' || typeof record.prerelease !== 'boolean') {
    throw new Error('GitHub release is missing draft/prerelease flags.')
  }
  if (!Array.isArray(record.assets)) {
    throw new Error('GitHub release is missing assets.')
  }
  return {
    tag_name: record.tag_name,
    name: record.name,
    body: record.body,
    html_url: record.html_url,
    draft: record.draft,
    prerelease: record.prerelease,
    assets: record.assets.map(parseRawReleaseAsset),
  }
}

export interface GitHubReleaseAsset {
  name: string
  downloadUrl: string
  size: number
  digest?: string
}

export interface GitHubRelease {
  version: string
  name: string
  releaseNotes?: string
  pageUrl: string
  assets: GitHubReleaseAsset[]
}

export interface DownloadedRelease {
  filePath: string
  sha256: string
}

export type DownloadProgressListener = (percent: number) => void

type Fetcher = typeof globalThis.fetch

const parseVersion = (version: string): readonly [number, number, number] => {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim())
  if (!match) throw new Error(`Unsupported release version: ${version}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

export const isNewerVersion = (candidate: string, installed: string): boolean => {
  const candidateParts = parseVersion(candidate)
  const installedParts = parseVersion(installed)
  for (let index = 0; index < candidateParts.length; index += 1) {
    const candidatePart = candidateParts[index] ?? 0
    const installedPart = installedParts[index] ?? 0
    if (candidatePart !== installedPart) return candidatePart > installedPart
  }
  return false
}

const getReleaseArchitecture = (architecture: NodeJS.Architecture): 'x64' | 'arm64' => {
  if (architecture === 'x64' || architecture === 'arm64') return architecture
  throw new Error(`Application updates are not available for ${architecture} builds.`)
}

export const selectWindowsInstaller = (
  release: GitHubRelease,
  architecture: NodeJS.Architecture,
): GitHubReleaseAsset => {
  const releaseArchitecture = getReleaseArchitecture(architecture)
  const expectedName = `session-lens-${release.version}-windows-${releaseArchitecture}-setup.exe`
  const asset = release.assets.find(
    (candidate) => candidate.name.toLowerCase() === expectedName.toLowerCase(),
  )
  if (!asset) throw new Error(`Release ${release.version} does not contain ${expectedName}.`)
  return asset
}

export class GitHubReleaseClient {
  private cachedRelease: { release: GitHubRelease; expiresAt: number } | null = null
  private cacheEvictionTimer: ReturnType<typeof setTimeout> | null = null
  private latestReleaseRequest: Promise<GitHubRelease> | null = null

  public constructor(private readonly fetcher: Fetcher = httpFetch) {}

  public async getLatestRelease(): Promise<GitHubRelease> {
    if (this.cachedRelease && this.cachedRelease.expiresAt > Date.now()) {
      return this.cachedRelease.release
    }
    if (!this.latestReleaseRequest) this.latestReleaseRequest = this.fetchLatestRelease()
    try {
      const release = await this.latestReleaseRequest
      this.cachedRelease = { release, expiresAt: Date.now() + RELEASE_CACHE_DURATION_MS }
      if (this.cacheEvictionTimer) clearTimeout(this.cacheEvictionTimer)
      this.cacheEvictionTimer = setTimeout(() => {
        this.cachedRelease = null
        this.cacheEvictionTimer = null
      }, RELEASE_CACHE_DURATION_MS)
      this.cacheEvictionTimer.unref?.()
      return release
    } finally {
      this.latestReleaseRequest = null
    }
  }

  public async downloadInstaller(
    asset: GitHubReleaseAsset,
    destinationDirectory: string,
    onProgress: DownloadProgressListener,
  ): Promise<DownloadedRelease> {
    this.assertTrustedAsset(asset)
    await mkdir(destinationDirectory, { recursive: true })
    const filePath = join(destinationDirectory, asset.name)
    const response = await this.fetcher(asset.downloadUrl, {
      headers: { 'User-Agent': 'SessionLens-Desktop' },
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
    if (!response.ok || !response.body) {
      throw new Error(`Update download failed with HTTP ${response.status}.`)
    }

    const handle = await open(filePath, 'w')
    const hash = createHash('sha256')
    const reader = response.body.getReader()
    let bytesWritten = 0
    let lastProgress = -1
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        await handle.write(chunk.value)
        hash.update(chunk.value)
        bytesWritten += chunk.value.byteLength
        const progress = Math.min(100, Math.floor((bytesWritten / asset.size) * 100))
        if (progress !== lastProgress) {
          lastProgress = progress
          onProgress(progress)
        }
      }
    } catch (error) {
      await handle.close()
      await unlink(filePath).catch(() => undefined)
      throw error
    }
    await handle.close()

    if (bytesWritten !== asset.size) {
      await unlink(filePath).catch(() => undefined)
      throw new Error(
        `Update size verification failed: expected ${asset.size}, received ${bytesWritten}.`,
      )
    }
    const sha256 = hash.digest('hex')
    if (asset.digest && asset.digest.toLowerCase() !== `sha256:${sha256}`) {
      await unlink(filePath).catch(() => undefined)
      throw new Error('Update checksum verification failed.')
    }
    onProgress(100)
    return { filePath, sha256 }
  }

  private async fetchLatestRelease(): Promise<GitHubRelease> {
    const response = await this.fetcher(RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SessionLens-Desktop',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) {
      throw new Error(`GitHub release request failed with HTTP ${response.status}.`)
    }
    return this.parseApiRelease(response)
  }

  private async parseApiRelease(response: Response): Promise<GitHubRelease> {
    const parsed = parseRawRelease((await response.json()) as unknown)
    if (parsed.draft || parsed.prerelease) {
      throw new Error('GitHub returned a release that is not a public stable release.')
    }
    const version = parsed.tag_name.replace(/^v/i, '')
    parseVersion(version)
    return {
      version,
      name: parsed.name ?? `${APP_NAME} v${version}`,
      ...(parsed.body ? { releaseNotes: parsed.body } : {}),
      pageUrl: parsed.html_url,
      assets: parsed.assets.map((asset) => ({
        name: asset.name,
        downloadUrl: asset.browser_download_url,
        size: asset.size,
        ...(asset.digest ? { digest: asset.digest } : {}),
      })),
    }
  }

  private assertTrustedAsset(asset: GitHubReleaseAsset): void {
    if (
      basename(asset.name) !== asset.name ||
      !(
        asset.name.toLowerCase().endsWith('-setup.exe') ||
        asset.name.toLowerCase().endsWith('.appimage')
      )
    ) {
      throw new Error('GitHub returned an invalid update asset name.')
    }
    let downloadUrl: URL
    let decodedFileName: string
    try {
      downloadUrl = new URL(asset.downloadUrl)
      const encodedFileName = downloadUrl.pathname.split('/').at(-1)
      decodedFileName = encodedFileName ? decodeURIComponent(encodedFileName) : ''
    } catch {
      throw new Error('GitHub returned an invalid update download URL.')
    }
    const normalizedPath = downloadUrl.pathname.toLowerCase()
    const hasExpectedFileName = decodedFileName.toLowerCase() === asset.name.toLowerCase()
    if (
      downloadUrl.origin.toLowerCase() !== GITHUB_ORIGIN ||
      downloadUrl.username ||
      downloadUrl.password ||
      downloadUrl.search ||
      downloadUrl.hash ||
      !normalizedPath.startsWith(RELEASE_DOWNLOAD_PATH_PREFIX.toLowerCase()) ||
      !hasExpectedFileName
    ) {
      throw new Error('GitHub returned an untrusted update download URL.')
    }
  }
}
