import { APP_AUTHOR, APP_AUTHOR_URL, APP_REPO, APP_REPO_URL } from '@shared/appInfo'
import { ExternalLink } from 'lucide-react'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tag } from '@renderer/ui/Feedback'
import logoUrl from '../../../../../../build/icon.svg'
import styles from '../SettingsPage.module.css'

export const AboutSection = (): React.JSX.Element => {
  const version = useAppSelector((state) => state.version)
  const desktop = useDesktopCommands()
  const { t } = useTranslation()

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.about')}</h1>
          <p>{t('settings.aboutDescription')}</p>
        </div>
      </header>

      <div className={styles.aboutCard}>
        <img className={styles.aboutLogo} src={logoUrl} alt="" />
        <div className={styles.aboutMeta}>
          <h2>{t('app.name')}</h2>
          <p>{t('app.tagline')}</p>
        </div>
        <div className={styles.aboutVersion}>
          <Tag>v{version}</Tag>
        </div>
      </div>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.links')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel title={t('settings.author')} description={APP_AUTHOR} />
            <Button
              variant="ghost"
              aria-label={APP_AUTHOR}
              icon={<ExternalLink size={14} />}
              onClick={() => void desktop.openExternal(APP_AUTHOR_URL)}
            />
          </div>
          <div className={styles.row}>
            <SettingLabel title={t('settings.sourceCode')} description={APP_REPO} />
            <Button
              variant="ghost"
              aria-label={APP_REPO}
              icon={<ExternalLink size={14} />}
              onClick={() => void desktop.openExternal(APP_REPO_URL)}
            />
          </div>
        </div>
      </section>
    </>
  )
}
