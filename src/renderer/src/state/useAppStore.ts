import { useSyncExternalStore } from 'react'
import { type AppState, appStore } from './AppStore'

export const useAppSelector = <T>(selector: (state: AppState) => T): T =>
  useSyncExternalStore(
    appStore.subscribe,
    () => selector(appStore.getState()),
    () => selector(appStore.getState()),
  )
