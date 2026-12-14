import { describe, expect, it, vi } from 'vitest'
import type { AppLogger } from '../src/main/logging/Logger'
import {
  ELECTRON_NOTIFY_ICON_MESSAGE,
  NIN_BALLOONSHOW,
  NIN_BALLOONTIMEOUT,
  NIN_BALLOONUSERCLICK,
  NIN_KEYSELECT,
  NIN_POPUPCLOSE,
  NIN_POPUPOPEN,
  NIN_SELECT,
  type SubclassCallback,
  translateNotifyIconV4Event,
  unpackNotifyIconV4LParam,
  type Win32NotifyIconApi,
  WindowsTrayTooltipController,
  WM_CONTEXTMENU,
  WM_LBUTTONDBLCLK,
  WM_LBUTTONDOWN,
  WM_LBUTTONUP,
  WM_MBUTTONDOWN,
  WM_MOUSEMOVE,
  WM_NCDESTROY,
  WM_RBUTTONDOWN,
  WM_RBUTTONUP,
} from '../src/main/tray/WindowsTrayTooltipSuppressor'

const createLogger = (): AppLogger => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
})

const packV4LParam = (iconId: number, event: number): number =>
  (((iconId & 0xffff) << 16) | (event & 0xffff)) >>> 0

const createFakeWin32Api = (options?: {
  hwnd?: number | null
  acceptedIds?: number[]
  taskbarCreatedMsg?: number
  failSubclass?: boolean
}) => {
  const accepted = new Set(options?.acceptedIds ?? [3])
  const taskbarCreatedMsg = options?.taskbarCreatedMsg ?? 0xc123
  let installedCallback: SubclassCallback | null = null
  const detachSync = vi.fn()
  const release = vi.fn()
  const defSubclassProc = vi.fn(() => 99)
  const setNotifyIconVersion4 = vi.fn((_hwnd: number | bigint, iconId: number) =>
    accepted.has(iconId),
  )
  const installSubclass = vi.fn((_hwnd: number | bigint, callback: SubclassCallback) => {
    if (options?.failSubclass) return null
    installedCallback = callback
    return { detachSync, release }
  })

  const api: Win32NotifyIconApi = {
    findOwnNotifyIconHostWindow: vi.fn(() => (options?.hwnd === undefined ? 0x1000 : options.hwnd)),
    registerTaskbarCreatedMessage: vi.fn(() => taskbarCreatedMsg),
    setNotifyIconVersion4,
    installSubclass,
    defSubclassProc,
  }

  return {
    api,
    accepted,
    taskbarCreatedMsg,
    detachSync,
    release,
    defSubclassProc,
    setNotifyIconVersion4,
    installSubclass,
    getCallback: () => installedCallback,
  }
}

describe('unpackNotifyIconV4LParam and translateNotifyIconV4Event', () => {
  it('unpacks icon ID and event from packed 32-bit and sign-extended 64-bit lParam values', () => {
    expect(unpackNotifyIconV4LParam(packV4LParam(3, WM_MOUSEMOVE))).toEqual({
      iconId: 3,
      event: WM_MOUSEMOVE,
    })
    expect(unpackNotifyIconV4LParam(-0x7ffffdffn)).toEqual({
      iconId: 0x8000,
      event: WM_LBUTTONDOWN,
    })
  })

  it('translates v4 mouse, context menu, keyboard activation, and balloon events without duplicates', () => {
    expect(translateNotifyIconV4Event(WM_MOUSEMOVE)).toBe(WM_MOUSEMOVE)
    expect(translateNotifyIconV4Event(WM_LBUTTONDOWN)).toBe(WM_LBUTTONDOWN)
    expect(translateNotifyIconV4Event(WM_LBUTTONDBLCLK)).toBe(WM_LBUTTONDBLCLK)
    expect(translateNotifyIconV4Event(WM_MBUTTONDOWN)).toBe(WM_MBUTTONDOWN)
    expect(translateNotifyIconV4Event(WM_CONTEXTMENU)).toBe(WM_CONTEXTMENU)
    expect(translateNotifyIconV4Event(NIN_KEYSELECT)).toBe(WM_LBUTTONDOWN)
    expect(translateNotifyIconV4Event(NIN_BALLOONSHOW)).toBe(NIN_BALLOONSHOW)
    expect(translateNotifyIconV4Event(NIN_BALLOONTIMEOUT)).toBe(NIN_BALLOONTIMEOUT)
    expect(translateNotifyIconV4Event(NIN_BALLOONUSERCLICK)).toBe(NIN_BALLOONUSERCLICK)

    expect(translateNotifyIconV4Event(WM_RBUTTONDOWN)).toBeNull()
    expect(translateNotifyIconV4Event(WM_RBUTTONUP)).toBeNull()
    expect(translateNotifyIconV4Event(WM_LBUTTONUP)).toBeNull()
    expect(translateNotifyIconV4Event(NIN_SELECT)).toBeNull()
    expect(translateNotifyIconV4Event(NIN_POPUPOPEN)).toBeNull()
    expect(translateNotifyIconV4Event(NIN_POPUPCLOSE)).toBeNull()
  })
})

describe('WindowsTrayTooltipController', () => {
  it('subclasses the tray host window before upgrading to NOTIFYICON_VERSION_4 and translates callbacks', () => {
    const callOrder: string[] = []
    const fake = createFakeWin32Api({ acceptedIds: [3] })
    let capturedCallback: SubclassCallback | null = null
    fake.installSubclass.mockImplementation((_hwnd, callback) => {
      callOrder.push('installSubclass')
      capturedCallback = callback
      return { detachSync: fake.detachSync, release: fake.release }
    })
    fake.setNotifyIconVersion4.mockImplementation((_hwnd, iconId) => {
      callOrder.push(`setVersion4:${iconId}`)
      return iconId === 3
    })

    const controller = new WindowsTrayTooltipController(fake.api)
    const handle = controller.attach(createLogger())

    expect(handle).not.toBeNull()
    expect(callOrder).toEqual(['installSubclass', 'setVersion4:3'])
    expect(capturedCallback).not.toBeNull()
    if (!capturedCallback) return

    const callback: SubclassCallback = capturedCallback
    expect(
      callback(0x1000, ELECTRON_NOTIFY_ICON_MESSAGE, 0x00200010, packV4LParam(3, WM_MOUSEMOVE)),
    ).toBe(99)
    expect(fake.defSubclassProc).toHaveBeenLastCalledWith(
      0x1000,
      ELECTRON_NOTIFY_ICON_MESSAGE,
      3,
      WM_MOUSEMOVE,
    )

    fake.defSubclassProc.mockClear()
    expect(
      callback(0x1000, ELECTRON_NOTIFY_ICON_MESSAGE, 0x00200010, packV4LParam(3, WM_RBUTTONDOWN)),
    ).toBe(1)
    expect(
      callback(0x1000, ELECTRON_NOTIFY_ICON_MESSAGE, 0x00200010, packV4LParam(3, NIN_POPUPOPEN)),
    ).toBe(1)
    expect(fake.defSubclassProc).not.toHaveBeenCalled()

    expect(
      callback(0x1000, ELECTRON_NOTIFY_ICON_MESSAGE, 0x00200010, packV4LParam(3, WM_CONTEXTMENU)),
    ).toBe(99)
    expect(fake.defSubclassProc).toHaveBeenLastCalledWith(
      0x1000,
      ELECTRON_NOTIFY_ICON_MESSAGE,
      3,
      WM_CONTEXTMENU,
    )

    expect(
      callback(0x1000, ELECTRON_NOTIFY_ICON_MESSAGE, 0x00200010, packV4LParam(3, NIN_KEYSELECT)),
    ).toBe(99)
    expect(fake.defSubclassProc).toHaveBeenLastCalledWith(
      0x1000,
      ELECTRON_NOTIFY_ICON_MESSAGE,
      3,
      WM_LBUTTONDOWN,
    )

    handle?.dispose()
    handle?.dispose()
    expect(fake.detachSync).toHaveBeenCalledTimes(1)
    expect(fake.release).toHaveBeenCalledTimes(1)
  })

  it('re-applies NOTIFYICON_VERSION_4 after Explorer broadcasts TaskbarCreated', () => {
    const fake = createFakeWin32Api({ acceptedIds: [3] })
    const controller = new WindowsTrayTooltipController(fake.api)
    const handle = controller.attach(createLogger())
    const callback = fake.getCallback()
    expect(handle).not.toBeNull()
    expect(callback).not.toBeNull()
    if (!callback) return

    fake.setNotifyIconVersion4.mockClear()
    const order: string[] = []
    fake.defSubclassProc.mockImplementation(() => {
      order.push('electronResetIcon')
      return 1
    })
    fake.setNotifyIconVersion4.mockImplementation(() => {
      order.push('reapplyVersion4')
      return true
    })

    expect(callback(0x1000, fake.taskbarCreatedMsg, 0, 0)).toBe(1)
    expect(order).toEqual(['electronResetIcon', 'reapplyVersion4'])
    expect(fake.setNotifyIconVersion4).toHaveBeenCalledWith(0x1000, 3)

    handle?.dispose()
  })

  it('tracks incremented icon IDs across tray destroy and recreate cycles', () => {
    const fake = createFakeWin32Api({ acceptedIds: [3] })
    const controller = new WindowsTrayTooltipController(fake.api)
    const logger = createLogger()

    const first = controller.attach(logger)
    expect(first).not.toBeNull()
    first?.dispose()

    fake.accepted.clear()
    fake.accepted.add(4)
    fake.setNotifyIconVersion4.mockClear()

    const second = controller.attach(logger)
    expect(second).not.toBeNull()
    expect(fake.setNotifyIconVersion4).toHaveBeenCalledTimes(1)
    expect(fake.setNotifyIconVersion4).toHaveBeenCalledWith(0x1000, 4)

    second?.dispose()
  })

  it('detaches synchronously and defers callback release on WM_NCDESTROY', async () => {
    const fake = createFakeWin32Api({ acceptedIds: [3] })
    const controller = new WindowsTrayTooltipController(fake.api)
    controller.attach(createLogger())
    const callback = fake.getCallback()
    expect(callback).not.toBeNull()
    if (!callback) return

    expect(callback(0x1000, WM_NCDESTROY, 0, 0)).toBe(99)
    expect(fake.detachSync).toHaveBeenCalledTimes(1)
    expect(fake.release).not.toHaveBeenCalled()

    await new Promise<void>((resolve) => setTimeout(resolve, 10))
    expect(fake.release).toHaveBeenCalledTimes(1)
  })

  it('cleans up the subclass and logs a warning if no tray icon accepts NIM_SETVERSION', () => {
    const fake = createFakeWin32Api({ acceptedIds: [] })
    const logger = createLogger()
    const controller = new WindowsTrayTooltipController(fake.api)

    expect(controller.attach(logger)).toBeNull()
    expect(fake.detachSync).toHaveBeenCalledTimes(1)
    expect(fake.release).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledTimes(1)
  })
})
