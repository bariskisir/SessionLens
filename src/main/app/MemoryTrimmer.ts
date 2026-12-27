import { createRequire } from 'node:module'
import type * as KoffiNamespace from 'koffi'
import { BrowserWindow, session } from 'electron'

const DEFAULT_TRIM_DELAY_MS = 1_500

type TrimWorkingSetFn = () => boolean

let cachedWindowsTrim: TrimWorkingSetFn | null | undefined

const createWindowsWorkingSetTrimmer = (): TrimWorkingSetFn => {
  const requireFn = createRequire(__filename)
  const koffi = requireFn('koffi') as typeof KoffiNamespace
  const kernel32 = koffi.load('kernel32.dll')
  const getCurrentProcess = kernel32.func('__stdcall', 'GetCurrentProcess', 'uintptr', []) as () =>
    number | bigint
  const setProcessWorkingSetSizeEx = kernel32.func(
    '__stdcall',
    'SetProcessWorkingSetSizeEx',
    'int',
    ['uintptr', 'intptr', 'intptr', 'uint32'],
  ) as (processHandle: number | bigint, minSize: number, maxSize: number, flags: number) => number

  return () => setProcessWorkingSetSizeEx(getCurrentProcess(), -1, -1, 0) !== 0
}

const getWindowsWorkingSetTrimmer = (): TrimWorkingSetFn | null => {
  if (cachedWindowsTrim !== undefined) return cachedWindowsTrim
  if (process.platform !== 'win32') {
    cachedWindowsTrim = null
    return null
  }
  try {
    cachedWindowsTrim = createWindowsWorkingSetTrimmer()
  } catch {
    cachedWindowsTrim = null
  }
  return cachedWindowsTrim
}

export interface MemoryTrimRuntime {
  hasOpenWindows(): boolean
  clearSessionCaches(): Promise<void>
  trimProcessWorkingSet(): void
}

const createDefaultRuntime = (): MemoryTrimRuntime => ({
  hasOpenWindows: () => BrowserWindow.getAllWindows().length > 0,
  clearSessionCaches: async () => {
    const defaultSession = session?.defaultSession
    if (!defaultSession) return
    await Promise.allSettled([defaultSession.clearCache(), defaultSession.clearCodeCaches({})])
  },
  trimProcessWorkingSet: () => {
    getWindowsWorkingSetTrimmer()?.()
  },
})

export class MemoryTrimmer {
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false

  public constructor(
    private readonly runtime: MemoryTrimRuntime = createDefaultRuntime(),
    private readonly delayMs: number = DEFAULT_TRIM_DELAY_MS,
  ) {}

  public cancel(): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }

  public schedule(delayMs: number = this.delayMs): void {
    if (this.disposed) return
    this.cancel()
    this.timer = setTimeout(() => {
      this.timer = null
      void this.trimNow()
    }, delayMs)
    this.timer.unref?.()
  }

  public async trimNow(): Promise<void> {
    if (this.disposed || this.runtime.hasOpenWindows()) return
    await this.runtime.clearSessionCaches().catch(() => undefined)
    if (this.disposed || this.runtime.hasOpenWindows()) return
    this.runtime.trimProcessWorkingSet()
  }

  public dispose(): void {
    this.disposed = true
    this.cancel()
  }
}
