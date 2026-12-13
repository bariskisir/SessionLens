import { useEffect, useRef } from 'react'
import { resolveInitialLocale, translate } from '@renderer/i18n'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { useToast } from '@renderer/ui/Toast'

const logger = createRendererLogger('AppBootstrap')

export const useAppBootstrap = (): void => {
  const { showError } = useToast()
  const showErrorRef = useRef(showError)

  useEffect(() => {
    showErrorRef.current = showError
  }, [showError])

  useEffect(() => {
    let active = true
    const cleanups = [
      window.app.onUpdateState((event) => appStore.setUpdateState(event)),
      window.app.onSettingsOpenRequested(() => appStore.setSettingsSection('general')),
    ]

    void window.app
      .bootstrap()
      .then((payload) => {
        if (!active) return
        appStore.hydrate(payload)
        document.documentElement.lang = payload.settings.uiLanguage
      })
      .catch((error: unknown) => {
        logger.error('Renderer bootstrap failed.', error)
        showErrorRef.current(translate(resolveInitialLocale(), 'errors.generic'))
      })

    return () => {
      active = false
      for (const unsubscribe of cleanups) unsubscribe()
    }
  }, [])
}
