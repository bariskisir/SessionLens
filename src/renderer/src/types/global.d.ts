import type { SessionLensApi } from '@shared/ipc'

declare global {
  interface Window {
    app: SessionLensApi
  }
}
