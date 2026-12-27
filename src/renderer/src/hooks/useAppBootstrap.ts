import { useCallback, useEffect, useRef, useState } from 'react'
import { resolveInitialLocale, translate } from '@renderer/i18n'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useToast } from '@renderer/ui/Toast'

const logger = createRendererLogger('AppBootstrap')

export const useAppBootstrap = (): { bootstrapFailed: boolean; retryBootstrap: () => void } => {
  const { showError } = useToast()
  const showErrorRef = useRef(showError)
  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)
  const [bootstrapFailed, setBootstrapFailed] = useState(false)

  useEffect(() => {
    showErrorRef.current = showError
  }, [showError])

  const loadBootstrap = useCallback((): void => {
    const requestId = ++requestIdRef.current
    setBootstrapFailed(false)
    void window.app
      .bootstrap()
      .then((payload) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return
        setBootstrapFailed(false)
        appStore.hydrate(payload)
        document.documentElement.lang = payload.settings.uiLanguage
      })
      .catch((error: unknown) => {
        if (!mountedRef.current || requestId !== requestIdRef.current) return
        logger.error('Renderer bootstrap failed.', error)
        setBootstrapFailed(true)
        showErrorRef.current(translate(resolveInitialLocale(), 'errors.generic'))
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const cleanups = [
      window.app.onUpdateState((event) => appStore.setUpdateState(event)),
      window.app.onSettingsOpenRequested(() => appStore.setSettingsSection('general')),
    ]
    loadBootstrap()
    return () => {
      mountedRef.current = false
      for (const unsubscribe of cleanups) unsubscribe()
    }
  }, [loadBootstrap])

  return { bootstrapFailed, retryBootstrap: loadBootstrap }
}
