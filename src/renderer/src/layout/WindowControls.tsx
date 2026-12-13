import { Minus, Square, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { useAppSelector } from '@renderer/state/useAppStore'
import styles from './Layout.module.css'

const logger = createRendererLogger('WindowControls')

const RestoreIcon = (): React.JSX.Element => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <rect x="2.5" y="5.5" width="8" height="8" rx="0.8" stroke="currentColor" />
    <path d="M5.5 5.5V2.5H13.5V10.5H10.5" stroke="currentColor" />
  </svg>
)

export const WindowControls = (): React.JSX.Element | null => {
  const platform = useAppSelector((state) => state.platform)
  const [maximized, setMaximized] = useState(false)
  const { t } = useTranslation()

  useEffect(() => {
    if (platform === 'darwin') return undefined
    let active = true
    void window.app
      .isWindowMaximized()
      .then((value) => {
        if (active) setMaximized(value)
      })
      .catch((error: unknown) => {
        logger.warn('Initial maximized state could not be loaded.', error)
      })
    const unsubscribe = window.app.onWindowMaximizedChange(setMaximized)
    return () => {
      active = false
      unsubscribe()
    }
  }, [platform])

  if (platform === 'darwin') return null

  const runWindowAction = (action: () => Promise<void>, message: string): void => {
    void action().catch((error: unknown) => logger.warn(message, error))
  }

  const toggleMaximized = (): void => {
    void window.app
      .toggleMaximizeWindow()
      .then(setMaximized)
      .catch((error: unknown) => {
        logger.warn('Window maximized state could not be changed.', error)
      })
  }

  return (
    <div className={`${styles.windowControls} no-drag`}>
      <button
        type="button"
        className={styles.controlButton}
        title={t('windowControls.minimize')}
        aria-label={t('windowControls.minimize')}
        onClick={() => runWindowAction(window.app.minimizeWindow, 'Window could not be minimized.')}
      >
        <Minus size={14} />
      </button>
      <button
        type="button"
        className={styles.controlButton}
        title={t(maximized ? 'windowControls.restore' : 'windowControls.maximize')}
        aria-label={t(maximized ? 'windowControls.restore' : 'windowControls.maximize')}
        onClick={toggleMaximized}
      >
        {maximized ? <RestoreIcon /> : <Square size={12} />}
      </button>
      <button
        type="button"
        className={`${styles.controlButton} ${styles.closeButton}`}
        title={t('windowControls.close')}
        aria-label={t('windowControls.close')}
        onClick={() => runWindowAction(window.app.closeWindow, 'Window could not be closed.')}
      >
        <X size={16} />
      </button>
    </div>
  )
}
