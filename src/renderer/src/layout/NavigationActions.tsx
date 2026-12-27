import type { ThemeMode } from '@shared/types'
import { Monitor, Moon, Pin, PinOff, Settings, Sun } from 'lucide-react'
import type { SettingsPatchBuilder } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { Tooltip } from '@renderer/ui/Feedback'
import styles from './Layout.module.css'

const NEXT_THEME: Record<ThemeMode, ThemeMode> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
}

interface NavigationActionsProps {
  onSettingsUpdate: (buildPatch: SettingsPatchBuilder) => Promise<void>
}

export const NavigationActions = ({
  onSettingsUpdate,
}: NavigationActionsProps): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const { t } = useTranslation()

  const themeIcon = (): React.JSX.Element => {
    if (settings.theme === 'light') return <Sun size={16} />
    if (settings.theme === 'dark') return <Moon size={16} />
    return <Monitor size={16} />
  }

  return (
    <div className={`${styles.navActions} no-drag`}>
      <Tooltip placement="bottom" title={t('settings.alwaysOnTop')}>
        <Button
          variant="ghost"
          active={settings.alwaysOnTop}
          aria-pressed={settings.alwaysOnTop}
          aria-label={t('settings.alwaysOnTop')}
          icon={settings.alwaysOnTop ? <Pin size={16} /> : <PinOff size={16} />}
          onClick={() =>
            void onSettingsUpdate((current) => ({ alwaysOnTop: !current.alwaysOnTop }))
          }
        />
      </Tooltip>
      <Tooltip placement="bottom-end" title={t(`themes.${settings.theme}`)}>
        <Button
          variant="ghost"
          aria-label={t(`themes.${settings.theme}`)}
          icon={themeIcon()}
          onClick={() => void onSettingsUpdate((current) => ({ theme: NEXT_THEME[current.theme] }))}
        />
      </Tooltip>
      <Tooltip placement="bottom-end" title={t('nav.settings')}>
        <Button
          variant="ghost"
          aria-label={t('nav.settings')}
          icon={<Settings size={16} />}
          onClick={() => appStore.setSettingsSection('general')}
        />
      </Tooltip>
    </div>
  )
}
