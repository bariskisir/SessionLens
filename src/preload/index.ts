import { IpcChannel, type SessionLensApi } from '@shared/ipc'
import type { UpdateStateEvent, UsageSnapshotEvent } from '@shared/types'
import { contextBridge, type IpcRendererEvent, ipcRenderer } from 'electron'

const subscribe = <T>(channel: IpcChannel, listener: (payload: T) => void): (() => void) => {
  const handler = (_event: IpcRendererEvent, payload: T): void => listener(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: SessionLensApi = {
  bootstrap: () => ipcRenderer.invoke(IpcChannel.AppBootstrap),
  saveSettings: (patch) => ipcRenderer.invoke(IpcChannel.SettingsSave, patch),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke(IpcChannel.WindowAlwaysOnTop, enabled),
  minimizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowMinimize),
  toggleMaximizeWindow: () => ipcRenderer.invoke(IpcChannel.WindowToggleMaximize),
  closeWindow: () => ipcRenderer.invoke(IpcChannel.WindowClose),
  isWindowMaximized: () => ipcRenderer.invoke(IpcChannel.WindowIsMaximized),
  setTheme: (theme) => ipcRenderer.invoke(IpcChannel.ThemeSet, theme),
  openExternal: (url) => ipcRenderer.invoke(IpcChannel.ShellOpenExternal, url),
  openLogsDirectory: () => ipcRenderer.invoke(IpcChannel.LogsOpenDirectory),
  writeLog: (entry) => ipcRenderer.send(IpcChannel.LogWrite, entry),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannel.UpdatesCheck),
  installUpdate: () => ipcRenderer.invoke(IpcChannel.UpdatesInstall),
  onUpdateState: (listener) => subscribe<UpdateStateEvent>(IpcChannel.UpdateState, listener),
  onWindowMaximizedChange: (listener) =>
    subscribe<boolean>(IpcChannel.WindowMaximizedChanged, listener),
  onSettingsOpenRequested: (listener) =>
    subscribe<void>(IpcChannel.SettingsOpenRequested, listener),
  requestUsageRefresh: () => ipcRenderer.invoke(IpcChannel.UsageRefreshRequest),
  sendTestNotification: () => ipcRenderer.invoke(IpcChannel.NotificationTest),
  getUsageSnapshot: () => ipcRenderer.invoke(IpcChannel.UsageSnapshot),
  onUsageSnapshot: (listener) =>
    subscribe<UsageSnapshotEvent>(IpcChannel.UsageSnapshotChanged, listener),
}

contextBridge.exposeInMainWorld('app', api)
