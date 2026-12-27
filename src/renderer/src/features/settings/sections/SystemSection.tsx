import { LOG_LEVELS } from '@shared/constants'
import type { LogLevel, UpdateStateEvent } from '@shared/types'
import { ExternalLink, FolderOpen, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { ProgressBar, SettingLabel } from '@renderer/ui/Feedback'
import { SelectField } from '@renderer/ui/SelectField'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

const useUpdateStatus = (update: UpdateStateEvent): string => {
  const { t } = useTranslation()
  if (update.state === 'idle') return t('settings.updateIdle')
  if (update.state === 'checking') return t('settings.checking')
  if (update.state === 'available') {
    return t('settings.updateAvailable', { version: update.version })
  }
  if (update.state === 'downloading') {
    return t('settings.downloading', { percent: update.percent ?? 0 })
  }
  if (update.state === 'downloaded') {
    return t('settings.readyToInstall', { version: update.version })
  }
  if (update.state === 'error') return t('settings.updateError')
  return t('settings.upToDate')
}

export const SystemSection = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const version = useAppSelector((state) => state.version)
  const update = useAppSelector((state) => state.update)
  const settingsCommands = useSettingsCommands()
  const desktop = useDesktopCommands()
  const updateStatus = useUpdateStatus(update)
  const { t } = useTranslation()
  const [installingUpdate, setInstallingUpdate] = useState(false)

  const updateDescription =
    update.state === 'error' && update.message
      ? `${t('settings.version', { version })} — ${update.message}`
      : t('settings.version', { version })

  const handleInstallUpdate = (): void => {
    setInstallingUpdate(true)
    void desktop.installUpdate().finally(() => setInstallingUpdate(false))
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.system')}</h1>
          <p>{t('settings.systemDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.updates')}</h2>
        </div>
        <div className={styles.card}>
          <div className={`${styles.row} ${styles.updateRow}`}>
            <SettingLabel title={updateStatus} description={updateDescription} />
            <div className={styles.control}>
              {update.state === 'downloaded' ? (
                <Button variant="primary" loading={installingUpdate} onClick={handleInstallUpdate}>
                  {t('settings.installNow')}
                </Button>
              ) : update.state === 'available' && update.pageUrl ? (
                <Button
                  variant="primary"
                  icon={<ExternalLink size={14} />}
                  onClick={() => {
                    if (update.pageUrl) void desktop.openExternal(update.pageUrl)
                  }}
                >
                  {t('settings.openDownloadPage')}
                </Button>
              ) : (
                <Button
                  icon={<RefreshCw size={14} />}
                  loading={update.state === 'checking' || update.state === 'downloading'}
                  onClick={() => void desktop.checkForUpdates()}
                >
                  {t('settings.checkUpdates')}
                </Button>
              )}
            </div>
            {update.state === 'downloading' && (
              <div className={styles.updateProgress}>
                <ProgressBar percent={update.percent ?? 0} />
              </div>
            )}
          </div>
          {update.releaseNotes && (
            <div className={styles.releaseNotes}>
              <strong>{t('settings.releaseNotes')}</strong>
              <pre>{update.releaseNotes}</pre>
            </div>
          )}
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.checkUpdatesOnStartup')}
              description={t('settings.checkUpdatesOnStartupDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.checkUpdatesOnStartup')}
                checked={settings.autoUpdate}
                onChange={(autoUpdate) => void settingsCommands.saveSettings({ autoUpdate })}
              />
            </div>
          </div>
          <div className={`${styles.row} ${settings.autoUpdate ? '' : styles.rowDisabled}`}>
            <SettingLabel
              title={t('settings.unattendedUpdates')}
              description={t('settings.unattendedUpdatesDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.unattendedUpdates')}
                checked={settings.unattendedUpdates}
                disabled={!settings.autoUpdate}
                onChange={(unattendedUpdates) =>
                  void settingsCommands.saveSettings({ unattendedUpdates })
                }
              />
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.diagnostics')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.logLevel')}
              description={t('settings.logLevelDescription')}
            />
            <div className={styles.control}>
              <SelectField<LogLevel>
                className={styles.compactControl}
                ariaLabel={t('settings.logLevel')}
                value={settings.logLevel}
                options={LOG_LEVELS.map((level) => ({
                  value: level,
                  label: t(`settings.logLevels.${level}`),
                }))}
                onChange={(logLevel) => void settingsCommands.saveSettings({ logLevel })}
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.logFiles')}
              description={t('settings.logFilesDescription')}
            />
            <div className={styles.control}>
              <Button
                icon={<FolderOpen size={14} />}
                onClick={() => void desktop.openLogsDirectory()}
              >
                {t('settings.openLogs')}
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.privacy')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.telemetryCollection')}
              description={t('settings.telemetryDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.telemetryCollection')}
                checked={settings.telemetryEnabled}
                onChange={(telemetryEnabled) =>
                  void settingsCommands.saveSettings({ telemetryEnabled })
                }
              />
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
