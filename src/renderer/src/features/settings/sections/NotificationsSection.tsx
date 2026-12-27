import { APP_NAME } from '@shared/appInfo'
import type { DiscordSettings, NotificationSettings, TelegramSettings } from '@shared/types'
import { Send } from 'lucide-react'
import { useState } from 'react'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel } from '@renderer/ui/Feedback'
import { NumberField, SecretField, TextField } from '@renderer/ui/Fields'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

export const NotificationsSection = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const settingsCommands = useSettingsCommands()
  const desktop = useDesktopCommands()
  const { t } = useTranslation()
  const [sendingTest, setSendingTest] = useState(false)

  const notificationsEnabled = settings.notification.enabled
  const high = settings.notification.high
  const critical = settings.notification.critical
  const telegramEnabled = settings.notification.telegram.enabled
  const discordEnabled = settings.notification.discord.enabled

  const updateNotification = (
    updater: (current: NotificationSettings) => NotificationSettings,
  ): void => {
    void settingsCommands.updateSettings((current) => ({
      notification: updater(current.notification),
    }))
  }

  const updateTelegram = (updater: (current: TelegramSettings) => TelegramSettings): void => {
    updateNotification((current) => ({
      ...current,
      telegram: updater(current.telegram),
    }))
  }

  const updateDiscord = (updater: (current: DiscordSettings) => DiscordSettings): void => {
    updateNotification((current) => ({
      ...current,
      discord: updater(current.discord),
    }))
  }

  const handleSendTest = (): void => {
    setSendingTest(true)
    void desktop.sendTestNotification().finally(() => setSendingTest(false))
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.notifications')}</h1>
          <p>{t('settings.notificationsDescription')}</p>
        </div>
        <div className={styles.pageHeaderActions}>
          <Button icon={<Send size={14} />} loading={sendingTest} onClick={handleSendTest}>
            {t('notifications.testButton')}
          </Button>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.thresholds')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('notifications.enabled')}
              description={t('notifications.enabledDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('notifications.enabled')}
                checked={notificationsEnabled}
                onChange={(enabled) => updateNotification((current) => ({ ...current, enabled }))}
              />
            </div>
          </div>

          <div className={`${styles.row} ${notificationsEnabled ? '' : styles.rowDisabled}`}>
            <SettingLabel
              title={t('notifications.highThreshold')}
              description={t('notifications.highThresholdDescription')}
            />
            <div className={styles.unitField}>
              <NumberField
                className={styles.numberCompact}
                ariaLabel={t('notifications.highThreshold')}
                disabled={!notificationsEnabled}
                min={1}
                max={Math.max(1, critical - 1)}
                value={high}
                onChange={(nextHigh) =>
                  updateNotification((current) => ({ ...current, high: nextHigh }))
                }
              />
              <span className={styles.unitLabel}>%</span>
            </div>
          </div>

          <div className={`${styles.row} ${notificationsEnabled ? '' : styles.rowDisabled}`}>
            <SettingLabel
              title={t('notifications.criticalThreshold')}
              description={t('notifications.criticalThresholdDescription')}
            />
            <div className={styles.unitField}>
              <NumberField
                className={styles.numberCompact}
                ariaLabel={t('notifications.criticalThreshold')}
                disabled={!notificationsEnabled}
                min={Math.min(100, high + 1)}
                max={100}
                value={critical}
                onChange={(nextCritical) =>
                  updateNotification((current) => ({ ...current, critical: nextCritical }))
                }
              />
              <span className={styles.unitLabel}>%</span>
            </div>
          </div>

          <div
            className={`${styles.thresholdPreview} ${notificationsEnabled ? '' : styles.rowDisabled}`}
          >
            <div className={styles.thresholdBar} aria-hidden="true">
              <div className={styles.thresholdLow} style={{ width: `${high}%` }} />
              <div
                className={styles.thresholdHigh}
                style={{ width: `${Math.max(0, critical - high)}%` }}
              />
              <div
                className={styles.thresholdCritical}
                style={{ width: `${Math.max(0, 100 - critical)}%` }}
              />
            </div>
            <div className={styles.thresholdLegend}>
              <span>0%</span>
              <span className={styles.thresholdLegendItem}>
                <span className={`${styles.legendSwatch} ${styles.thresholdHigh}`} />
                {t('notifications.highThreshold')}: {high}%
              </span>
              <span className={styles.thresholdLegendItem}>
                <span className={`${styles.legendSwatch} ${styles.thresholdCritical}`} />
                {t('notifications.criticalThreshold')}: {critical}%
              </span>
              <span>100%</span>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.remoteChannels')}</h2>
        </div>

        <div className={styles.cardStack}>
          <div className={styles.card}>
            <div className={styles.row}>
              <SettingLabel
                title={t('notifications.telegram.enabled')}
                description={t('notifications.telegram.enabledDescription')}
              />
              <div className={styles.control}>
                <Switch
                  ariaLabel={t('notifications.telegram.enabled')}
                  checked={telegramEnabled}
                  onChange={(enabled) => updateTelegram((current) => ({ ...current, enabled }))}
                />
              </div>
            </div>

            {telegramEnabled && (
              <div className={styles.channelBody}>
                <div className={styles.row}>
                  <SettingLabel
                    title={t('notifications.telegram.token')}
                    description={t('notifications.telegram.tokenDescription')}
                  />
                  <div className={styles.control}>
                    <SecretField
                      className={styles.wideControl}
                      ariaLabel={t('notifications.telegram.token')}
                      placeholder={t('notifications.telegram.token')}
                      value={settings.notification.telegram.token ?? ''}
                      normalize={(value) => value.trim()}
                      onChange={(value) =>
                        updateTelegram((current) => ({ ...current, token: value || null }))
                      }
                    />
                  </div>
                </div>
                <div className={styles.row}>
                  <SettingLabel
                    title={t('notifications.telegram.chatId')}
                    description={t('notifications.telegram.chatIdDescription')}
                  />
                  <div className={styles.control}>
                    <TextField
                      className={styles.compactControl}
                      ariaLabel={t('notifications.telegram.chatId')}
                      value={settings.notification.telegram.chatId}
                      normalize={(value) => value.trim()}
                      onChange={(chatId) => updateTelegram((current) => ({ ...current, chatId }))}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className={styles.card}>
            <div className={styles.row}>
              <SettingLabel
                title={t('notifications.discord.enabled')}
                description={t('notifications.discord.enabledDescription')}
              />
              <div className={styles.control}>
                <Switch
                  ariaLabel={t('notifications.discord.enabled')}
                  checked={discordEnabled}
                  onChange={(enabled) => updateDiscord((current) => ({ ...current, enabled }))}
                />
              </div>
            </div>

            {discordEnabled && (
              <div className={styles.channelBody}>
                <div className={styles.row}>
                  <SettingLabel
                    title={t('notifications.discord.webhookUrl')}
                    description={t('notifications.discord.webhookUrlDescription')}
                  />
                  <div className={styles.control}>
                    <SecretField
                      className={styles.wideControl}
                      ariaLabel={t('notifications.discord.webhookUrl')}
                      placeholder={t('notifications.discord.webhookUrl')}
                      value={settings.notification.discord.webhookUrl ?? ''}
                      normalize={(value) => value.trim()}
                      onChange={(value) =>
                        updateDiscord((current) => ({
                          ...current,
                          webhookUrl: value || null,
                        }))
                      }
                    />
                  </div>
                </div>
                <div className={styles.row}>
                  <SettingLabel
                    title={t('notifications.discord.username')}
                    description={t('notifications.discord.usernameDescription')}
                  />
                  <div className={styles.control}>
                    <TextField
                      className={styles.compactControl}
                      ariaLabel={t('notifications.discord.username')}
                      placeholder={APP_NAME}
                      value={settings.notification.discord.username}
                      normalize={(value) => value.trim() || APP_NAME}
                      onChange={(username) =>
                        updateDiscord((current) => ({ ...current, username }))
                      }
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  )
}
