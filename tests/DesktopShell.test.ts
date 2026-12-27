import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { IpcChannel } from '@shared/ipc'
import type { ProviderResult, UpdateStateEvent } from '@shared/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  configureStartOnLogin,
  isHiddenStartupLaunch,
  START_HIDDEN_ARGUMENT,
} from '../src/main/app/Startup'
import {
  buildLocalServerCommand,
  parseActivatorClsids,
  parseLocalServerValue,
} from '../src/main/app/ToastActivatorRepair'
import { TelemetryService } from '../src/main/telemetry/TelemetryService'
import { computeIconBars } from '../src/main/tray/IconLayout'
import {
  renderTrayIconPng,
  renderTrayPixels,
  TRAY_ICON_SIZE,
} from '../src/main/tray/TrayIconRenderer'
import { isNewerVersion, selectWindowsInstaller } from '../src/main/updates/GitHubReleaseClient'
import { UpdateService } from '../src/main/updates/UpdateService'
import { isTrustedRendererNavigation } from '../src/main/window/NavigationPolicy'
import {
  fitWindowBoundsToDisplays,
  parsePersistedWindowState,
} from '../src/main/window/WindowState'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('IconLayout and TrayIconRenderer', () => {
  it('computes auto and manual bars and renders a valid PNG', () => {
    const results: ProviderResult[] = [
      {
        kind: 'metric',
        providerId: 'codex',
        providerName: 'Codex',
        windows: [
          { providerId: 'codex', providerName: 'Codex', label: 'Session', usedPercent: 20 },
          { providerId: 'codex', providerName: 'Codex', label: 'Weekly', usedPercent: 85 },
        ],
      },
    ]

    const autoBars = computeIconBars(results)
    expect(autoBars).toHaveLength(2)

    const manualBars = computeIconBars(results, { mode: 'manual', bars: { Codex: 60 } })
    expect(manualBars).toHaveLength(3)
    expect(manualBars[0]?.weight).toBe(30)
    expect(manualBars[2]).toEqual({ usedPercent: null, weight: 40, provider: 'None' })

    const pixels = renderTrayPixels(autoBars)
    expect(pixels.length).toBe(TRAY_ICON_SIZE * TRAY_ICON_SIZE * 4)

    const png = renderTrayIconPng(autoBars)
    expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  })
})

describe('WindowState, NavigationPolicy, Startup, and ToastActivatorRepair', () => {
  it('fits saved window bounds into connected display work areas', () => {
    const valid = parsePersistedWindowState({
      revision: 1,
      bounds: { x: 100, y: 100, width: 1000, height: 700 },
      maximized: false,
      fullScreen: false,
    })
    expect(valid).not.toBeNull()
    expect(parsePersistedWindowState({ revision: 2 })).toBeNull()

    const fitted = fitWindowBoundsToDisplays({ x: 1800, y: 100, width: 800, height: 600 }, [
      { x: 0, y: 0, width: 1920, height: 1040 },
    ])
    expect(fitted).toEqual({ x: 1120, y: 100, width: 800, height: 600 })
    expect(
      fitWindowBoundsToDisplays({ x: 5000, y: 5000, width: 400, height: 400 }, [
        { x: 0, y: 0, width: 1920, height: 1040 },
      ]),
    ).toBeNull()
  })

  it('allows only packaged renderer path or exact dev origin', () => {
    expect(
      isTrustedRendererNavigation(
        'http://localhost:5173/index.html',
        'C:/app/out/renderer/index.html',
        'http://localhost:5173',
      ),
    ).toBe(true)
    expect(
      isTrustedRendererNavigation(
        'https://evil.example/index.html',
        'C:/app/out/renderer/index.html',
        'http://localhost:5173',
      ),
    ).toBe(false)
  })

  it('handles login registration and hidden startup args', () => {
    const setLoginItemSettings = vi.fn()
    configureStartOnLogin({ isPackaged: true, setLoginItemSettings }, 'win32', true)
    expect(setLoginItemSettings).toHaveBeenCalledWith({
      openAtLogin: true,
      args: [START_HIDDEN_ARGUMENT],
    })
    expect(isHiddenStartupLaunch(['app.exe', START_HIDDEN_ARGUMENT])).toBe(true)
    expect(isHiddenStartupLaunch(['app.exe', '-Embedding'])).toBe(true)
    expect(isHiddenStartupLaunch(['app.exe'])).toBe(false)
  })

  it('parses Windows toast activator registry outputs', () => {
    const sample =
      'HKEY_CURRENT_USER\\Software\\Classes\\CLSID\\{11111111-2222-3333-4444-555555555555}\n'
    expect(parseActivatorClsids(sample)).toEqual(['{11111111-2222-3333-4444-555555555555}'])
    expect(parseLocalServerValue('    (Default)    REG_SZ    C:\\electron.exe\n')).toBe(
      'C:\\electron.exe',
    )
    expect(buildLocalServerCommand('C:\\electron.exe', 'C:\\app')).toBe(
      '"C:\\electron.exe" "C:\\app"',
    )
  })
})

describe('UpdateService, TelemetryService, and IpcChannel', () => {
  it('compares versions, selects installers, and emits update states', async () => {
    expect(isNewerVersion('1.6.0', '1.5.1')).toBe(true)
    expect(isNewerVersion('1.5.1', '1.5.1')).toBe(false)

    const release = {
      version: '1.6.0',
      name: 'Session Lens v1.6.0',
      pageUrl: 'https://github.com/bariskisir/SessionLens/releases/tag/v1.6.0',
      assets: [
        {
          name: 'session-lens-1.6.0-windows-x64-setup.exe',
          downloadUrl:
            'https://github.com/bariskisir/SessionLens/releases/download/v1.6.0/session-lens-1.6.0-windows-x64-setup.exe',
          size: 1024,
        },
      ],
    }
    expect(selectWindowsInstaller(release, 'x64').name).toContain('x64')

    const events: UpdateStateEvent[] = []
    const updater = new UpdateService(
      { info: vi.fn(), error: vi.fn() },
      {
        getLatestRelease: vi.fn().mockResolvedValue(release),
        downloadInstaller: vi
          .fn()
          .mockResolvedValue({ filePath: 'C:/tmp/setup.exe', sha256: 'abc' }),
      },
      {
        isPackaged: true,
        version: '1.5.1',
        architecture: 'x64',
        platform: 'win32',
        temporaryDirectory: 'C:/tmp',
        quit: vi.fn(),
        launchInstaller: vi.fn().mockResolvedValue(undefined),
      },
    )
    updater.initialize((event) => events.push(event))
    expect(updater.getState()).toEqual({ state: 'idle' })
    await updater.checkForUpdates()
    expect(events.map((event) => event.state)).toEqual(['checking', 'available', 'downloaded'])
    expect(updater.getState()).toMatchObject({ state: 'downloaded', version: '1.6.0' })
  })

  it('tracks startup telemetry once when enabled and skips when disabled', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sessionlens-telemetry-'))
    tempDirs.push(dir)

    const fetcher = vi.fn(async () => new Response('', { status: 200 }))
    const telemetry = new TelemetryService(dir, fetcher)

    await telemetry.trackStartup({
      appName: 'SessionLens',
      enabled: false,
      version: '1.5.1',
      platform: 'win32',
      locale: 'en',
    })
    expect(fetcher).not.toHaveBeenCalled()

    await telemetry.trackStartup({
      appName: 'SessionLens',
      enabled: true,
      version: '1.5.1',
      platform: 'win32',
      locale: 'tr',
    })
    await telemetry.trackStartup({
      appName: 'SessionLens',
      enabled: true,
      version: '1.5.1',
      platform: 'win32',
      locale: 'tr',
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('has unique IPC channel names', () => {
    const values = Object.values(IpcChannel)
    expect(new Set(values).size).toBe(values.length)
  })
})
