import { createRequire } from 'node:module'
import type * as KoffiNamespace from 'koffi'
import type { AppLogger } from '../logging/Logger'

const WM_APP = 0x8000
export const ELECTRON_NOTIFY_ICON_MESSAGE = WM_APP + 1

export const WM_CONTEXTMENU = 0x007b
export const WM_NCDESTROY = 0x0082
export const WM_MOUSEMOVE = 0x0200
export const WM_LBUTTONDOWN = 0x0201
export const WM_LBUTTONUP = 0x0202
export const WM_LBUTTONDBLCLK = 0x0203
export const WM_RBUTTONDOWN = 0x0204
export const WM_RBUTTONUP = 0x0205
export const WM_RBUTTONDBLCLK = 0x0206
export const WM_MBUTTONDOWN = 0x0207
export const WM_MBUTTONDBLCLK = 0x0209
export const NIN_SELECT = 0x0400
export const NIN_KEYSELECT = 0x0401
export const NIN_BALLOONSHOW = 0x0402
export const NIN_BALLOONTIMEOUT = 0x0404
export const NIN_BALLOONUSERCLICK = 0x0405
export const NIN_POPUPOPEN = 0x0406
export const NIN_POPUPCLOSE = 0x0407

const NIM_SETVERSION = 0x00000004
const NOTIFYICON_VERSION_4 = 4
const ELECTRON_NOTIFY_ICON_HOST_CLASS = 'Electron_NotifyIconHostWindow'
const SUBCLASS_ID = 0x534c5434
const INITIAL_ELECTRON_ICON_ID = 3
const MAX_ICON_ID_PROBE_SPAN = 32

const ZERO_TIP = new Array<number>(128).fill(0)
const ZERO_INFO = new Array<number>(256).fill(0)
const ZERO_INFO_TITLE = new Array<number>(64).fill(0)
const ZERO_GUID = { Data1: 0, Data2: 0, Data3: 0, Data4: [0, 0, 0, 0, 0, 0, 0, 0] }

export type WindowHandle = number | bigint
export type NativeWord = number | bigint

export interface NativeTooltipSuppressionHandle {
  dispose: () => void
}

export type SubclassCallback = (
  hwnd: WindowHandle,
  msg: number,
  wParam: NativeWord,
  lParam: NativeWord,
) => NativeWord

export interface SubclassRegistration {
  detachSync: () => void
  release: () => void
}

export interface Win32NotifyIconApi {
  findOwnNotifyIconHostWindow: () => WindowHandle | null
  registerTaskbarCreatedMessage: () => number
  setNotifyIconVersion4: (hwnd: WindowHandle, iconId: number) => boolean
  installSubclass: (hwnd: WindowHandle, callback: SubclassCallback) => SubclassRegistration | null
  defSubclassProc: (
    hwnd: WindowHandle,
    msg: number,
    wParam: NativeWord,
    lParam: NativeWord,
  ) => NativeWord
}

export const unpackNotifyIconV4LParam = (lParam: NativeWord): { iconId: number; event: number } => {
  const packed = Number(BigInt(lParam) & 0xffffffffn)
  return {
    event: packed & 0xffff,
    iconId: (packed >>> 16) & 0xffff,
  }
}

export const translateNotifyIconV4Event = (event: number): number | null => {
  switch (event) {
    case WM_MOUSEMOVE:
    case WM_LBUTTONDOWN:
    case WM_LBUTTONDBLCLK:
    case WM_MBUTTONDOWN:
    case WM_MBUTTONDBLCLK:
    case WM_RBUTTONDBLCLK:
    case WM_CONTEXTMENU:
    case NIN_BALLOONSHOW:
    case NIN_BALLOONTIMEOUT:
    case NIN_BALLOONUSERCLICK:
      return event
    case NIN_KEYSELECT:
      return WM_LBUTTONDOWN
    default:
      return null
  }
}

export class WindowsTrayTooltipController {
  private hwnd: WindowHandle | null = null
  private taskbarCreatedMsg = 0
  private subclass: SubclassRegistration | null = null
  private readonly activeIconIds = new Set<number>()
  private nextCandidateId = INITIAL_ELECTRON_ICON_ID

  public constructor(private readonly api: Win32NotifyIconApi) {}

  public attach(logger: AppLogger): NativeTooltipSuppressionHandle | null {
    const hwnd = this.api.findOwnNotifyIconHostWindow()
    if (hwnd === null) {
      logger.warn('TrayManager', 'Electron tray host window was not found for tooltip suppression.')
      return null
    }

    if (this.hwnd !== null && this.hwnd !== hwnd) {
      this.teardownSubclass()
      this.activeIconIds.clear()
    }

    if (!this.subclass) {
      this.taskbarCreatedMsg = this.api.registerTaskbarCreatedMessage()
      const registration = this.api.installSubclass(hwnd, this.handleMessage)
      if (!registration) {
        logger.warn('TrayManager', 'Electron tray host window could not be subclassed.')
        return null
      }
      this.hwnd = hwnd
      this.subclass = registration
    }

    const iconId = this.upgradeNewTrayIcon(hwnd)
    if (iconId === null) {
      if (this.activeIconIds.size === 0) this.teardownSubclass()
      logger.warn('TrayManager', 'Windows tray icon could not be switched to NOTIFYICON_VERSION_4.')
      return null
    }

    let disposed = false
    return {
      dispose: () => {
        if (disposed) return
        disposed = true
        this.activeIconIds.delete(iconId)
        if (this.activeIconIds.size === 0) this.teardownSubclass()
      },
    }
  }

  private upgradeNewTrayIcon(hwnd: WindowHandle): number | null {
    const candidates: number[] = []
    for (let offset = 0; offset < MAX_ICON_ID_PROBE_SPAN; offset += 1) {
      candidates.push(this.nextCandidateId + offset)
    }
    for (let id = 1; id < this.nextCandidateId; id += 1) {
      candidates.push(id)
    }

    for (const candidateId of candidates) {
      if (this.activeIconIds.has(candidateId)) continue
      if (this.api.setNotifyIconVersion4(hwnd, candidateId)) {
        this.activeIconIds.add(candidateId)
        this.nextCandidateId = candidateId + 1
        return candidateId
      }
    }
    return null
  }

  private readonly handleMessage: SubclassCallback = (hwnd, msg, wParam, lParam) => {
    try {
      if (msg === WM_NCDESTROY) {
        const registration = this.subclass
        this.subclass = null
        this.hwnd = null
        this.activeIconIds.clear()
        registration?.detachSync()
        const result = this.api.defSubclassProc(hwnd, msg, wParam, lParam)
        if (registration) {
          const timer = setTimeout(() => registration.release(), 0)
          timer.unref()
        }
        return result
      }

      if (this.taskbarCreatedMsg !== 0 && msg === this.taskbarCreatedMsg) {
        const result = this.api.defSubclassProc(hwnd, msg, wParam, lParam)
        for (const iconId of this.activeIconIds) {
          this.api.setNotifyIconVersion4(hwnd, iconId)
        }
        return result
      }

      if (msg === ELECTRON_NOTIFY_ICON_MESSAGE) {
        const { iconId, event } = unpackNotifyIconV4LParam(lParam)
        if (this.activeIconIds.has(iconId)) {
          const translated = translateNotifyIconV4Event(event)
          if (translated === null) return 1
          return this.api.defSubclassProc(hwnd, msg, iconId, translated)
        }
      }
    } catch {
      return this.api.defSubclassProc(hwnd, msg, wParam, lParam)
    }

    return this.api.defSubclassProc(hwnd, msg, wParam, lParam)
  }

  private teardownSubclass(): void {
    const registration = this.subclass
    this.subclass = null
    this.hwnd = null
    if (!registration) return
    registration.detachSync()
    registration.release()
  }
}

type FindWindowExWFn = (
  parent: WindowHandle,
  childAfter: WindowHandle,
  className: string | null,
  windowName: string | null,
) => WindowHandle
type GetWindowThreadProcessIdFn = (hwnd: WindowHandle, pidOut: number[]) => number
type RegisterWindowMessageWFn = (messageName: string) => number
type ShellNotifyIconWFn = (dwMessage: number, lpData: Record<string, unknown>) => number
type SetWindowSubclassFn = (
  hwnd: WindowHandle,
  callback: bigint,
  subclassId: number,
  refData: number,
) => number
type RemoveWindowSubclassFn = (hwnd: WindowHandle, callback: bigint, subclassId: number) => number
type DefSubclassProcFn = (
  hwnd: WindowHandle,
  msg: number,
  wParam: NativeWord,
  lParam: NativeWord,
) => NativeWord

const createWin32NotifyIconApi = (): Win32NotifyIconApi => {
  const requireFn = createRequire(__filename)
  const koffi = requireFn('koffi') as typeof KoffiNamespace

  const guidStruct = koffi.struct('SessionLensWin32Guid', {
    Data1: 'uint32',
    Data2: 'uint16',
    Data3: 'uint16',
    Data4: koffi.array('uint8', 8),
  })

  const notifyIconDataStruct = koffi.struct('SessionLensNotifyIconDataW', {
    cbSize: 'uint32',
    hWnd: 'uintptr',
    uID: 'uint32',
    uFlags: 'uint32',
    uCallbackMessage: 'uint32',
    hIcon: 'uintptr',
    szTip: koffi.array('uint16', 128),
    dwState: 'uint32',
    dwStateMask: 'uint32',
    szInfo: koffi.array('uint16', 256),
    uVersion: 'uint32',
    szInfoTitle: koffi.array('uint16', 64),
    dwInfoFlags: 'uint32',
    guidItem: guidStruct,
    hBalloonIcon: 'uintptr',
  })

  const notifyIconDataSize = koffi.sizeof(notifyIconDataStruct)

  const subclassProcProto = koffi.proto('__stdcall', 'SessionLensSubclassProc', 'intptr', [
    'uintptr',
    'uint32',
    'uintptr',
    'intptr',
    'uintptr',
    'uintptr',
  ])

  const user32 = koffi.load('user32.dll')
  const shell32 = koffi.load('shell32.dll')
  const comctl32 = koffi.load('comctl32.dll')

  const findWindowExW = user32.func('__stdcall', 'FindWindowExW', 'uintptr', [
    'uintptr',
    'uintptr',
    'str16',
    'str16',
  ]) as unknown as FindWindowExWFn

  const getWindowThreadProcessId = user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', [
    'uintptr',
    '_Out_ uint32 *',
  ]) as unknown as GetWindowThreadProcessIdFn

  const registerWindowMessageW = user32.func('__stdcall', 'RegisterWindowMessageW', 'uint32', [
    'str16',
  ]) as unknown as RegisterWindowMessageWFn

  const shellNotifyIconW = shell32.func('__stdcall', 'Shell_NotifyIconW', 'int', [
    'uint32',
    koffi.pointer(notifyIconDataStruct),
  ]) as unknown as ShellNotifyIconWFn

  const setWindowSubclass = comctl32.func('__stdcall', 'SetWindowSubclass', 'int', [
    'uintptr',
    koffi.pointer(subclassProcProto),
    'uintptr',
    'uintptr',
  ]) as unknown as SetWindowSubclassFn

  const removeWindowSubclass = comctl32.func('__stdcall', 'RemoveWindowSubclass', 'int', [
    'uintptr',
    koffi.pointer(subclassProcProto),
    'uintptr',
  ]) as unknown as RemoveWindowSubclassFn

  const defSubclassProc = comctl32.func('__stdcall', 'DefSubclassProc', 'intptr', [
    'uintptr',
    'uint32',
    'uintptr',
    'intptr',
  ]) as unknown as DefSubclassProcFn

  return {
    findOwnNotifyIconHostWindow: () => {
      let previous: WindowHandle = 0
      const pidOut = [0]
      for (;;) {
        const hwnd = findWindowExW(0, previous, ELECTRON_NOTIFY_ICON_HOST_CLASS, null)
        if (!hwnd) return null
        getWindowThreadProcessId(hwnd, pidOut)
        if (pidOut[0] === process.pid) return hwnd
        previous = hwnd
      }
    },
    registerTaskbarCreatedMessage: () => registerWindowMessageW('TaskbarCreated'),
    setNotifyIconVersion4: (hwnd, iconId) =>
      shellNotifyIconW(NIM_SETVERSION, {
        cbSize: notifyIconDataSize,
        hWnd: hwnd,
        uID: iconId,
        uFlags: 0,
        uCallbackMessage: 0,
        hIcon: 0,
        szTip: ZERO_TIP,
        dwState: 0,
        dwStateMask: 0,
        szInfo: ZERO_INFO,
        uVersion: NOTIFYICON_VERSION_4,
        szInfoTitle: ZERO_INFO_TITLE,
        dwInfoFlags: 0,
        guidItem: ZERO_GUID,
        hBalloonIcon: 0,
      }) !== 0,
    installSubclass: (hwnd, callback) => {
      const pointer = koffi.register(
        (h: WindowHandle, msg: number, wParam: NativeWord, lParam: NativeWord) =>
          callback(h, msg, wParam, lParam),
        koffi.pointer(subclassProcProto),
      )
      if (setWindowSubclass(hwnd, pointer, SUBCLASS_ID, 0) === 0) {
        koffi.unregister(pointer)
        return null
      }
      let detached = false
      let released = false
      return {
        detachSync: () => {
          if (detached) return
          detached = true
          removeWindowSubclass(hwnd, pointer, SUBCLASS_ID)
        },
        release: () => {
          if (released) return
          released = true
          koffi.unregister(pointer)
        },
      }
    },
    defSubclassProc: (hwnd, msg, wParam, lParam) => defSubclassProc(hwnd, msg, wParam, lParam),
  }
}

let sharedController: WindowsTrayTooltipController | null | undefined

export const suppressWindowsNativeTrayTooltip = (
  logger: AppLogger,
): NativeTooltipSuppressionHandle | null => {
  if (process.platform !== 'win32' || !process.versions.electron) return null
  if (sharedController === undefined) {
    try {
      sharedController = new WindowsTrayTooltipController(createWin32NotifyIconApi())
    } catch (error) {
      sharedController = null
      logger.warn(
        'TrayManager',
        'Windows native tray tooltip suppressor could not initialize.',
        error,
      )
      return null
    }
  }
  return sharedController ? sharedController.attach(logger) : null
}
