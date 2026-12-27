import { Bell, Info, LayoutPanelTop, Server, Settings2, SlidersHorizontal } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { appStore, type SettingsSection } from '@renderer/state/AppStore'
import { useAppSelector } from '@renderer/state/useAppStore'
import styles from './SettingsPage.module.css'
import { AboutSection } from './sections/AboutSection'
import { GeneralSection } from './sections/GeneralSection'
import { NotificationsSection } from './sections/NotificationsSection'
import { ProvidersSection } from './sections/ProvidersSection'
import { SystemSection } from './sections/SystemSection'
import { TraySection } from './sections/TraySection'

const SECTION_COMPONENTS: Record<SettingsSection, React.ComponentType> = {
  general: GeneralSection,
  providers: ProvidersSection,
  tray: TraySection,
  notifications: NotificationsSection,
  system: SystemSection,
  about: AboutSection,
}

interface NavItem {
  key: SettingsSection
  label: string
  icon: React.JSX.Element
  badge?: string | undefined
  dot?: boolean | undefined
}

export const SettingsPage = (): React.JSX.Element => {
  const section = useAppSelector((state) => state.settingsSection)
  const providers = useAppSelector((state) => state.settings.providers)
  const update = useAppSelector((state) => state.update)
  const version = useAppSelector((state) => state.version)
  const viewportRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()

  useEffect(() => {
    if (section && viewportRef.current) viewportRef.current.scrollTop = 0
  }, [section])

  const enabledProviderCount = providers.filter((provider) => provider.enabled).length
  const hasUpdateBadge = update.state === 'available' || update.state === 'downloaded'

  const primaryItems: NavItem[] = [
    { key: 'general', label: t('settings.general'), icon: <Settings2 size={16} /> },
    {
      key: 'providers',
      label: t('settings.providers'),
      icon: <Server size={16} />,
      badge: enabledProviderCount > 0 ? String(enabledProviderCount) : undefined,
    },
    { key: 'tray', label: t('settings.tray'), icon: <LayoutPanelTop size={16} /> },
    { key: 'notifications', label: t('settings.notifications'), icon: <Bell size={16} /> },
  ]

  const secondaryItems: NavItem[] = [
    {
      key: 'system',
      label: t('settings.system'),
      icon: <SlidersHorizontal size={16} />,
      dot: hasUpdateBadge,
    },
    { key: 'about', label: t('settings.about'), icon: <Info size={16} /> },
  ]

  const SectionComponent = SECTION_COMPONENTS[section] ?? GeneralSection

  const renderNavItem = (item: NavItem): React.JSX.Element => {
    const active = section === item.key
    return (
      <button
        type="button"
        key={item.key}
        aria-current={active ? 'page' : undefined}
        className={`${styles.navItem} ${active ? styles.navItemActive : ''}`}
        onClick={() => appStore.setSettingsSection(item.key)}
      >
        <span className={styles.navIcon}>{item.icon}</span>
        <span className={styles.navLabel}>{item.label}</span>
        {item.badge !== undefined && <span className={styles.navBadge}>{item.badge}</span>}
        {item.dot && <span className={styles.navDot} aria-hidden="true" />}
      </button>
    )
  }

  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar} aria-label={t('settings.title')}>
        <nav className={styles.navGroups}>
          <div className={styles.navGroup}>{primaryItems.map(renderNavItem)}</div>
          <hr className={styles.navDivider} />
          <div className={styles.navGroup}>{secondaryItems.map(renderNavItem)}</div>
        </nav>
        <button
          type="button"
          className={styles.sidebarFooter}
          onClick={() => appStore.setSettingsSection('about')}
        >
          <span>{t('app.name')}</span>
          <span className={styles.sidebarVersion}>v{version}</span>
        </button>
      </aside>
      <div ref={viewportRef} className={styles.viewport}>
        <div className={styles.content}>
          <SectionComponent />
        </div>
      </div>
    </main>
  )
}
