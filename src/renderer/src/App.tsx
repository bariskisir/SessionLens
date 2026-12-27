import { Download, RotateCcw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAppBootstrap } from '@renderer/hooks/useAppBootstrap'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { Titlebar } from '@renderer/layout/Titlebar'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import logoUrl from '../../../build/icon.svg'
import styles from './App.module.css'
import { SettingsPage } from './features/settings/SettingsPage'

const shouldShowUpdateNotice = (update: { state: string; pageUrl?: string }): boolean =>
  update.state === 'downloaded' || (update.state === 'available' && update.pageUrl !== undefined)

export const App = (): React.JSX.Element => {
  const { bootstrapFailed, retryBootstrap } = useAppBootstrap()
  const initialized = useAppSelector((state) => state.initialized)
  const update = useAppSelector((state) => state.update)
  const desktop = useDesktopCommands()
  const settings = useSettingsCommands()
  const { t } = useTranslation()
  const [dismissedNoticeKey, setDismissedNoticeKey] = useState<string | null>(null)
  const [installingUpdate, setInstallingUpdate] = useState(false)

  useEffect(() => {
    if (update.state === 'checking') setDismissedNoticeKey(null)
  }, [update.state])

  const noticeKey = `${update.state}:${update.version ?? ''}`
  const showUpdateNotice = shouldShowUpdateNotice(update) && dismissedNoticeKey !== noticeKey

  const handleInstallUpdate = (): void => {
    setInstallingUpdate(true)
    void desktop.installUpdate().finally(() => setInstallingUpdate(false))
  }

  return (
    <div className={styles.shell}>
      <Titlebar onSettingsUpdate={settings.updateSettings} />
      <div className={styles.body}>
        {initialized ? (
          <div className={styles.workspace}>
            <SettingsPage />
          </div>
        ) : (
          <div className={styles.loadingScreen}>
            <img className={styles.loadingLogo} src={logoUrl} alt="" />
            <span>{bootstrapFailed ? t('errors.generic') : t('common.loading')}</span>
            {bootstrapFailed && (
              <Button size="sm" icon={<RotateCcw size={13} />} onClick={retryBootstrap}>
                {t('common.retry')}
              </Button>
            )}
          </div>
        )}
      </div>
      {initialized && showUpdateNotice && (
        <div className={styles.updateNotice} role="status" aria-live="polite">
          <Download size={15} className={styles.updateNoticeIcon} />
          <span className={styles.updateNoticeText}>
            {update.state === 'downloaded'
              ? t('settings.readyToInstall', { version: update.version })
              : t('settings.updateAvailable', { version: update.version })}
          </span>
          <Button
            size="sm"
            variant="primary"
            loading={update.state === 'downloaded' && installingUpdate}
            onClick={() =>
              update.state === 'downloaded'
                ? handleInstallUpdate()
                : update.pageUrl && void desktop.openExternal(update.pageUrl)
            }
          >
            {update.state === 'downloaded'
              ? t('settings.installNow')
              : t('settings.openDownloadPage')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('common.dismiss')}
            icon={<X size={14} />}
            onClick={() => setDismissedNoticeKey(noticeKey)}
          />
        </div>
      )}
    </div>
  )
}
