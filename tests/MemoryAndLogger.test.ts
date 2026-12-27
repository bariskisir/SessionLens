import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryTrimmer } from '../src/main/app/MemoryTrimmer'
import { Logger } from '../src/main/logging/Logger'
import {
  AntigravityAuthStore,
  decodeWindowsCredentialBlob,
} from '../src/main/providers/oauth/antigravity/AntigravityAuthStore'

const tempDirs: string[] = []

afterEach(async () => {
  vi.useRealTimers()
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
})

describe('MemoryTrimmer', () => {
  it('clears caches and trims working set after idle delay when no windows are open', async () => {
    vi.useFakeTimers()
    let openWindows = false
    const clearSessionCaches = vi.fn().mockResolvedValue(undefined)
    const trimProcessWorkingSet = vi.fn()

    const trimmer = new MemoryTrimmer(
      {
        hasOpenWindows: () => openWindows,
        clearSessionCaches,
        trimProcessWorkingSet,
      },
      1_000,
    )

    trimmer.schedule()
    await vi.advanceTimersByTimeAsync(999)
    expect(clearSessionCaches).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(clearSessionCaches).toHaveBeenCalledTimes(1)
    expect(trimProcessWorkingSet).toHaveBeenCalledTimes(1)

    openWindows = true
    trimmer.schedule()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(clearSessionCaches).toHaveBeenCalledTimes(1)
    expect(trimProcessWorkingSet).toHaveBeenCalledTimes(1)

    openWindows = false
    trimmer.schedule()
    trimmer.cancel()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(clearSessionCaches).toHaveBeenCalledTimes(1)
    trimmer.dispose()
  })
})

describe('Logger', () => {
  it('writes daily app and error logs, respects level filtering, and prunes expired files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sessionlens-logger-'))
    tempDirs.push(dir)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'app.2020-01-01.log'), 'expired\n', 'utf8')
    await writeFile(join(dir, 'app-error.2020-01-01.log'), 'expired-err\n', 'utf8')

    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => undefined)

    try {
      const logger = new Logger(dir, 'warn')
      logger.debug('Test', 'hidden debug')
      logger.info('Test', 'hidden info')
      logger.warn('Test', 'visible warn', { code: 1 })
      logger.error('Test', 'visible error', new Error('boom'))

      await new Promise((resolve) => setTimeout(resolve, 30))

      const files = await readdir(dir)
      expect(files).not.toContain('app.2020-01-01.log')
      expect(files).not.toContain('app-error.2020-01-01.log')

      const appLogName = files.find((name) => /^app\.\d{4}-\d{2}-\d{2}\.log$/.test(name))
      const errLogName = files.find((name) => /^app-error\.\d{4}-\d{2}-\d{2}\.log$/.test(name))
      expect(appLogName).toBeDefined()
      expect(errLogName).toBeDefined()
      if (!appLogName || !errLogName) return

      const appContent = await readFile(join(dir, appLogName), 'utf8')
      const errContent = await readFile(join(dir, errLogName), 'utf8')
      expect(appContent).not.toContain('hidden debug')
      expect(appContent).not.toContain('hidden info')
      expect(appContent).toContain('[Test] visible warn | {"code":1}')
      expect(appContent).toContain('[Test] visible error | Error: boom')
      expect(errContent).toContain('[Test] visible warn')
      expect(errContent).toContain('[Test] visible error')
    } finally {
      infoSpy.mockRestore()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
      debugSpy.mockRestore()
    }
  })
})

describe('AntigravityAuthStore', () => {
  it('decodes UTF-8 and UTF-16LE BOM Windows credential blobs cleanly', () => {
    expect(decodeWindowsCredentialBlob(Buffer.from('{"ok":true}\0\0', 'utf8'))).toBe('{"ok":true}')
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('{"token":"abc"}\0', 'utf16le'),
    ])
    expect(decodeWindowsCredentialBlob(utf16)).toBe('{"token":"abc"}')
  })

  it('reads and writes via injected Windows credential backend when running on win32', async () => {
    if (process.platform !== 'win32') return
    let stored: string | null = null
    const backend = {
      read: vi.fn(() => stored),
      write: vi.fn((_target: string, secret: string) => {
        stored = secret
        return true
      }),
    }
    const store = new AntigravityAuthStore(backend)
    expect(await store.read()).toBeNull()

    await store.save({
      accessToken: 'tok-123',
      refreshToken: 'ref-456',
      expiry: '2026-12-27T12:00:00.000Z',
    })
    expect(backend.write).toHaveBeenCalledTimes(1)

    const loaded = await store.read()
    expect(loaded).toMatchObject({
      accessToken: 'tok-123',
      refreshToken: 'ref-456',
      expiry: '2026-12-27T12:00:00.000Z',
    })
  })
})
