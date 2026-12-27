import { DEFAULT_SETTINGS } from '@shared/defaults'
import type {
  AppSettings,
  BootstrapPayload,
  DesktopPlatform,
  UpdateStateEvent,
} from '@shared/types'

export type SettingsSection =
  'general' | 'providers' | 'tray' | 'notifications' | 'system' | 'about'

export interface AppState {
  initialized: boolean
  settingsSection: SettingsSection
  settingsSidebarCollapsed: boolean
  settings: AppSettings
  platform: DesktopPlatform
  version: string
  environmentApiKeys: Record<string, string>
  update: UpdateStateEvent
}

export const createInitialAppState = (): AppState => ({
  initialized: false,
  settingsSection: 'general',
  settingsSidebarCollapsed: false,
  settings: structuredClone(DEFAULT_SETTINGS),
  platform: 'win32',
  version: '0.0.0',
  environmentApiKeys: {},
  update: { state: 'idle' },
})

export class AppStore {
  private state: AppState
  private readonly listeners = new Set<() => void>()

  public constructor(initialState: AppState = createInitialAppState()) {
    this.state = initialState
  }

  public getState = (): AppState => this.state

  public subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  public hydrate(payload: BootstrapPayload): void {
    if (this.state.initialized) return
    this.update({
      ...this.state,
      initialized: true,
      settings: payload.settings,
      platform: payload.platform,
      version: payload.version,
      environmentApiKeys: payload.environmentApiKeys,
    })
  }

  public setSettingsSection(section: SettingsSection): void {
    if (this.state.settingsSection === section) return
    this.update({ ...this.state, settingsSection: section })
  }

  public setSettingsSidebarCollapsed(settingsSidebarCollapsed: boolean): void {
    if (this.state.settingsSidebarCollapsed === settingsSidebarCollapsed) return
    this.update({ ...this.state, settingsSidebarCollapsed })
  }

  public setSettings(settings: AppSettings): void {
    this.update({ ...this.state, settings })
  }

  public setUpdateState(update: UpdateStateEvent): void {
    this.update({ ...this.state, update })
  }

  private update(next: AppState): void {
    this.state = next
    for (const listener of this.listeners) listener()
  }
}

export const appStore = new AppStore()
