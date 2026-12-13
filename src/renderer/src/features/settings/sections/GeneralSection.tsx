import { APP_LOCALES, PAGE_ZOOM_LIMITS, TIME_FORMATS } from '@shared/constants'
import type { AppLocale, ThemeMode, TimeFormat } from '@shared/types'
import { Minus, Monitor, Moon, Plus, RotateCcw, Sun } from 'lucide-react'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tooltip } from '@renderer/ui/Feedback'
import { SegmentedControl } from '@renderer/ui/SegmentedControl'
import { SelectField } from '@renderer/ui/SelectField'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

export const GeneralSection = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const settingsCommands = useSettingsCommands()
  const { t } = useTranslation()

  const changePageZoom = (delta: number): void => {
    const pageZoom = Math.min(
      PAGE_ZOOM_LIMITS.max,
      Math.max(PAGE_ZOOM_LIMITS.min, Number((settings.pageZoom + delta).toFixed(1))),
    )
    void settingsCommands.saveSettings({ pageZoom })
  }

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.general')}</h1>
          <p>{t('settings.generalDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.displaySettings')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.theme')}
              description={t('settings.themeDescription')}
            />
            <div className={styles.control}>
              <SegmentedControl<ThemeMode>
                value={settings.theme}
                options={[
                  {
                    value: 'light',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Sun size={14} />
                        {t('themes.light')}
                      </span>
                    ),
                  },
                  {
                    value: 'dark',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Moon size={14} />
                        {t('themes.dark')}
                      </span>
                    ),
                  },
                  {
                    value: 'system',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Monitor size={14} />
                        {t('themes.system')}
                      </span>
                    ),
                  },
                ]}
                onChange={(theme) => void settingsCommands.saveSettings({ theme })}
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.pageZoom')}
              description={t('settings.pageZoomDescription')}
            />
            <div className={styles.stepper}>
              <Tooltip title={t('settings.zoomOut')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.zoomOut')}
                  disabled={settings.pageZoom <= PAGE_ZOOM_LIMITS.min}
                  icon={<Minus size={14} />}
                  onClick={() => changePageZoom(-PAGE_ZOOM_LIMITS.step)}
                />
              </Tooltip>
              <span className={styles.stepperValue}>{Math.round(settings.pageZoom * 100)}%</span>
              <Tooltip title={t('settings.zoomIn')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.zoomIn')}
                  disabled={settings.pageZoom >= PAGE_ZOOM_LIMITS.max}
                  icon={<Plus size={14} />}
                  onClick={() => changePageZoom(PAGE_ZOOM_LIMITS.step)}
                />
              </Tooltip>
              <Tooltip title={t('settings.resetZoom')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.resetZoom')}
                  disabled={settings.pageZoom === PAGE_ZOOM_LIMITS.default}
                  icon={<RotateCcw size={13} />}
                  onClick={() =>
                    void settingsCommands.saveSettings({ pageZoom: PAGE_ZOOM_LIMITS.default })
                  }
                />
              </Tooltip>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.languageRegion')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.interfaceLanguage')}
              description={t('settings.interfaceLanguageDescription')}
            />
            <div className={styles.control}>
              <SelectField
                className={styles.compactControl}
                ariaLabel={t('settings.interfaceLanguage')}
                value={settings.uiLanguage}
                options={APP_LOCALES.map((locale) => ({
                  value: locale,
                  label: t(`locales.${locale}`),
                }))}
                onChange={(uiLanguage: AppLocale) =>
                  void settingsCommands.saveSettings({ uiLanguage })
                }
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.timeFormat')}
              description={t('settings.timeFormatDescription')}
            />
            <div className={styles.control}>
              <SelectField
                className={styles.compactControl}
                ariaLabel={t('settings.timeFormat')}
                value={settings.timeFormat}
                options={TIME_FORMATS.map((timeFormat) => ({
                  value: timeFormat,
                  label: t(`settings.timeFormats.${timeFormat}`),
                }))}
                onChange={(timeFormat: TimeFormat) =>
                  void settingsCommands.saveSettings({ timeFormat })
                }
              />
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.startupWindow')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.startOnStartup')}
              description={t('settings.startOnStartupDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.startOnStartup')}
                checked={settings.startOnStartup}
                onChange={(startOnStartup) =>
                  void settingsCommands.saveSettings({ startOnStartup })
                }
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.alwaysOnTop')}
              description={t('settings.alwaysOnTopDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.alwaysOnTop')}
                checked={settings.alwaysOnTop}
                onChange={(alwaysOnTop) => void settingsCommands.saveSettings({ alwaysOnTop })}
              />
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
