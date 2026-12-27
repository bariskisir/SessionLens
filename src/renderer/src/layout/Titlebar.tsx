import type { SettingsPatchBuilder } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import logoUrl from '../../../../build/icon.svg'
import styles from './Layout.module.css'
import { NavigationActions } from './NavigationActions'
import { WindowControls } from './WindowControls'

interface TitlebarProps {
  onSettingsUpdate: (buildPatch: SettingsPatchBuilder) => Promise<void>
}

export const Titlebar = ({ onSettingsUpdate }: TitlebarProps): React.JSX.Element => {
  const platform = useAppSelector((state) => state.platform)
  const { t } = useTranslation()

  return (
    <header
      className={`${styles.titlebar} ${platform === 'darwin' ? styles.nativeControls : ''} drag-region`}
    >
      <div className={`${styles.topActions} no-drag`}>
        <Button
          variant="ghost"
          className={styles.titleButton}
          aria-label={t('app.name')}
          icon={<img className={styles.titleLogo} src={logoUrl} alt="" />}
          onClick={() => appStore.setSettingsSection('general')}
        />
      </div>
      <div className={styles.rightActions}>
        <NavigationActions onSettingsUpdate={onSettingsUpdate} />
        <WindowControls />
      </div>
    </header>
  )
}
