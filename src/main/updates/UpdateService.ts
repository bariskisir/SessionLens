import { spawn } from 'node:child_process'
import { join } from 'node:path'
import type { AppSettings, UpdateStateEvent } from '@shared/types'
import { app } from 'electron'
import {
  type DownloadedRelease,
  type DownloadProgressListener,
  type GitHubRelease,
  type GitHubReleaseAsset,
  GitHubReleaseClient,
  isNewerVersion,
  selectWindowsInstaller,
} from './GitHubReleaseClient'

export const WINDOWS_INSTALLER_ARGUMENTS = ['/S', '--updated', '--force-run'] as const

export interface UpdateRuntime {
  isPackaged: boolean
  version: string
  architecture: NodeJS.Architecture
  platform: NodeJS.Platform
  temporaryDirectory: string
  quit(): void
  launchInstaller(filePath: string): Promise<void>
}

export interface UpdateLogger {
  error(module: string, message: string, details?: unknown): void
  info(module: string, message: string, details?: unknown): void
}

export interface UpdateClient {
  getLatestRelease(): Promise<GitHubRelease>
  downloadInstaller(
    asset: GitHubReleaseAsset,
    destinationDirectory: string,
    onProgress: DownloadProgressListener,
  ): Promise<DownloadedRelease>
}

const launchInstaller = async (filePath: string): Promise<void> => {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(filePath, [...WINDOWS_INSTALLER_ARGUMENTS], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

const createRuntime = (): UpdateRuntime => ({
  isPackaged: app.isPackaged,
  version: app.getVersion(),
  architecture: process.arch,
  platform: process.platform,
  temporaryDirectory: join(app.getPath('temp'), app.name, 'Updates'),
  quit: () => app.quit(),
  launchInstaller,
})

export class UpdateService {
  private listener: ((event: UpdateStateEvent) => void) | null = null
  private currentState: UpdateStateEvent = { state: 'idle' }
  private checkPromise: Promise<void> | null = null
  private downloadedInstallerPath: string | null = null
  private unattendedUpdatesEnabled = false

  public constructor(
    private readonly logger: UpdateLogger,
    private readonly client: UpdateClient = new GitHubReleaseClient(),
    private readonly runtime: UpdateRuntime = createRuntime(),
  ) {}

  public initialize(listener: (event: UpdateStateEvent) => void): void {
    this.listener = listener
  }

  public getState(): UpdateStateEvent {
    return this.currentState
  }

  public applySettings(settings: Pick<AppSettings, 'autoUpdate' | 'unattendedUpdates'>): void {
    this.unattendedUpdatesEnabled = settings.autoUpdate && settings.unattendedUpdates
  }

  public async checkForUpdates(): Promise<void> {
    if (this.checkPromise) return this.checkPromise
    this.checkPromise = this.performUpdateCheck().finally(() => {
      this.checkPromise = null
    })
    return this.checkPromise
  }

  public async quitAndInstall(): Promise<void> {
    if (!this.downloadedInstallerPath) {
      throw new Error('No downloaded update is ready to install.')
    }
    this.logger.info('UpdateService', 'Launching application update installer.')
    await this.runtime.launchInstaller(this.downloadedInstallerPath)
    this.runtime.quit()
  }

  private async performUpdateCheck(): Promise<void> {
    this.emit({ state: 'checking' })
    try {
      const release = await this.client.getLatestRelease()
      if (!isNewerVersion(release.version, this.runtime.version)) {
        this.emit({ state: 'up-to-date', version: this.runtime.version })
        return
      }
      if (this.runtime.platform === 'linux') {
        this.emit({
          state: 'available',
          version: release.version,
          pageUrl: release.pageUrl,
          ...(release.releaseNotes ? { releaseNotes: release.releaseNotes } : {}),
        })
        return
      }
      if (!this.runtime.isPackaged) {
        this.emit({
          state: 'available',
          version: release.version,
          ...(release.releaseNotes ? { releaseNotes: release.releaseNotes } : {}),
        })
        return
      }
      await this.downloadRelease(release)
    } catch (error) {
      this.logger.error('UpdateService', 'Desktop update failed.', error)
      const message = error instanceof Error ? error.message : 'Unknown update failure.'
      this.emit({ state: 'error', message })
      throw error
    }
  }

  private async downloadRelease(release: GitHubRelease): Promise<void> {
    const releaseMetadata = {
      version: release.version,
      ...(release.releaseNotes ? { releaseNotes: release.releaseNotes } : {}),
    }
    this.emit({ state: 'available', ...releaseMetadata })
    const asset = selectWindowsInstaller(release, this.runtime.architecture)
    const downloaded = await this.client.downloadInstaller(
      asset,
      this.runtime.temporaryDirectory,
      (percent) => this.emit({ state: 'downloading', percent, ...releaseMetadata }),
    )
    this.downloadedInstallerPath = downloaded.filePath
    this.logger.info('UpdateService', 'Application update downloaded.', {
      version: release.version,
      sha256: downloaded.sha256,
    })
    this.emit({ state: 'downloaded', percent: 100, ...releaseMetadata })
    if (this.unattendedUpdatesEnabled) {
      this.logger.info('UpdateService', 'Installing downloaded update without user interaction.')
      await this.quitAndInstall()
    }
  }

  private emit(event: UpdateStateEvent): void {
    this.currentState = event
    this.listener?.(event)
  }
}
