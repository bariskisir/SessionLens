import { REFRESH_MAX_MINUTES } from '@shared/constants'
import { getProviderDescriptor } from '@shared/providers'
import type { ProviderSettings } from '@shared/types'
import { GripVertical, RefreshCw, Search, X } from 'lucide-react'
import { useState } from 'react'
import { useDesktopCommands } from '@renderer/hooks/useDesktopCommands'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tooltip } from '@renderer/ui/Feedback'
import { NumberField, SecretField } from '@renderer/ui/Fields'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'

type ProviderFilter = 'all' | 'enabled' | 'oauth' | 'apiKey'

const monogramOf = (name: string): string => {
  const letters = name.replace(/[^a-zA-Z0-9]/g, '')
  return (letters.slice(0, 2) || name.slice(0, 2)).toUpperCase()
}

const isInteractiveControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, button, [role="switch"]') !== null

export const ProvidersSection = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const environmentApiKeys = useAppSelector((state) => state.environmentApiKeys)
  const settingsCommands = useSettingsCommands()
  const desktop = useDesktopCommands()
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<ProviderFilter>('all')
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [dropIndex, setDropIndex] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const updateProvider = (
    providerName: string,
    updater: (provider: ProviderSettings) => ProviderSettings,
  ): void => {
    void settingsCommands.updateSettings((current) => ({
      providers: current.providers.map((provider) =>
        provider.name === providerName ? updater(provider) : provider,
      ),
    }))
  }

  const moveProvider = (fromIndex: number, toIndex: number): void => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return
    void settingsCommands.updateSettings((current) => {
      const providers = [...current.providers]
      const [moved] = providers.splice(fromIndex, 1)
      if (!moved) return {}
      providers.splice(toIndex, 0, moved)
      return { providers }
    })
  }

  const handleRefresh = (): void => {
    setRefreshing(true)
    void desktop.requestUsageRefresh().finally(() => setRefreshing(false))
  }

  const normalizedQuery = query.trim().toLowerCase()
  const canReorder = filter === 'all' && normalizedQuery === ''

  const indexedProviders = settings.providers.map((provider, index) => ({
    provider,
    index,
    descriptor: getProviderDescriptor(provider.id ?? provider.name),
  }))

  const counts = {
    all: indexedProviders.length,
    enabled: indexedProviders.filter((item) => item.provider.enabled).length,
    oauth: indexedProviders.filter(
      (item) => (item.descriptor?.authKind ?? item.provider.type) === 'oauth',
    ).length,
    apiKey: indexedProviders.filter(
      (item) => (item.descriptor?.authKind ?? item.provider.type) === 'apiKey',
    ).length,
  }

  const visibleProviders = indexedProviders.filter(({ provider, descriptor }) => {
    const authKind = descriptor?.authKind ?? provider.type
    if (filter === 'enabled' && !provider.enabled) return false
    if (filter === 'oauth' && authKind !== 'oauth') return false
    if (filter === 'apiKey' && authKind !== 'apiKey') return false
    if (
      normalizedQuery &&
      !provider.name.toLowerCase().includes(normalizedQuery) &&
      !(provider.id ?? '').toLowerCase().includes(normalizedQuery)
    ) {
      return false
    }
    return true
  })

  const filterPills: Array<{ key: ProviderFilter; label: string; count: number }> = [
    { key: 'all', label: t('providers.filterAll'), count: counts.all },
    { key: 'enabled', label: t('providers.filterEnabled'), count: counts.enabled },
    { key: 'oauth', label: t('providers.filterOAuth'), count: counts.oauth },
    { key: 'apiKey', label: t('providers.filterApiKey'), count: counts.apiKey },
  ]

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.providers')}</h1>
          <p>{t('settings.providersDescription')}</p>
        </div>
        <div className={styles.pageHeaderActions}>
          <Button icon={<RefreshCw size={14} />} loading={refreshing} onClick={handleRefresh}>
            {t('settings.refreshNow')}
          </Button>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.polling')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('notifications.refreshInterval')}
              description={t('notifications.refreshIntervalDescription')}
            />
            <div className={styles.unitField}>
              <NumberField
                className={styles.numberCompact}
                ariaLabel={t('notifications.refreshInterval')}
                min={1}
                max={REFRESH_MAX_MINUTES}
                value={settings.refresh.minute}
                onChange={(minute) => void settingsCommands.saveSettings({ refresh: { minute } })}
              />
              <span className={styles.unitLabel}>{t('notifications.minutes')}</span>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('providers.displayOrder')}</h2>
        </div>

        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={14} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="text"
              className={styles.searchInput}
              value={query}
              placeholder={t('providers.searchPlaceholder')}
              aria-label={t('providers.searchPlaceholder')}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query !== '') {
                  event.preventDefault()
                  setQuery('')
                }
              }}
            />
            {query !== '' && (
              <button
                type="button"
                className={styles.searchClear}
                aria-label={t('providers.clearFilter')}
                onClick={() => setQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>
          <div className={styles.filterGroup}>
            {filterPills.map((pill) => (
              <button
                key={pill.key}
                type="button"
                aria-pressed={filter === pill.key}
                className={`${styles.filterPill} ${filter === pill.key ? styles.filterPillActive : ''}`}
                onClick={() => setFilter(pill.key)}
              >
                <span>{pill.label}</span>
                <span className={styles.filterCount}>{pill.count}</span>
              </button>
            ))}
          </div>
        </div>

        <p className={styles.reorderHint}>
          {canReorder ? t('providers.reorderHint') : t('providers.reorderPausedHint')}
        </p>

        {visibleProviders.length === 0 ? (
          <div className={styles.emptyState}>
            <span>{t('providers.noMatches')}</span>
            <Button
              size="sm"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              {t('providers.clearFilter')}
            </Button>
          </div>
        ) : (
          <div className={styles.providerList}>
            {visibleProviders.map(({ provider, index, descriptor }) => {
              const authKind = descriptor?.authKind ?? provider.type
              const isOAuth = authKind === 'oauth'
              const supportsWarmWindow = descriptor?.capabilities.warmWindow ?? false
              const warmWindowEnabled = provider.startWindowAfterReset ?? supportsWarmWindow
              const envKeyName = descriptor?.credentialEnvVar ?? null
              const hasEnvKey = envKeyName !== null && environmentApiKeys[envKeyName] !== undefined
              const iconKey = descriptor?.iconKey ?? null
              const isDragging = dragIndex === index
              const isDropTarget = dropIndex === index && dragIndex !== null && dragIndex !== index
              const dropDirectionClass = isDropTarget
                ? dragIndex > index
                  ? styles.providerDropBefore
                  : styles.providerDropAfter
                : ''
              const showCapabilityRow = isOAuth || supportsWarmWindow

              return (
                <article
                  key={provider.name}
                  draggable={canReorder}
                  className={[
                    styles.providerCard,
                    provider.enabled ? styles.providerCardEnabled : '',
                    canReorder ? styles.providerCardDraggable : '',
                    isDragging ? styles.providerDragging : '',
                    isDropTarget ? styles.providerDropTarget : '',
                    dropDirectionClass,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onMouseDownCapture={(event) => {
                    const card = event.currentTarget
                    if (canReorder && isInteractiveControl(event.target)) {
                      card.draggable = false
                      window.addEventListener(
                        'mouseup',
                        () => {
                          card.draggable = canReorder
                        },
                        { once: true },
                      )
                    } else {
                      card.draggable = canReorder
                    }
                  }}
                  onDragStart={(event) => {
                    if (!canReorder || isInteractiveControl(event.target)) {
                      event.preventDefault()
                      return
                    }
                    setDragIndex(index)
                    event.dataTransfer.effectAllowed = 'move'
                    event.dataTransfer.setData('text/plain', String(index))
                  }}
                  onDragOver={(event) => {
                    if (!canReorder) return
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (dropIndex !== index) setDropIndex(index)
                  }}
                  onDragLeave={(event) => {
                    if (
                      dropIndex === index &&
                      !event.currentTarget.contains(event.relatedTarget as Node | null)
                    ) {
                      setDropIndex(null)
                    }
                  }}
                  onDrop={(event) => {
                    if (!canReorder) return
                    event.preventDefault()
                    const source = dragIndex ?? Number(event.dataTransfer.getData('text/plain'))
                    setDragIndex(null)
                    setDropIndex(null)
                    if (Number.isInteger(source)) moveProvider(source, index)
                  }}
                  onDragEnd={(event) => {
                    event.currentTarget.draggable = canReorder
                    setDragIndex(null)
                    setDropIndex(null)
                  }}
                >
                  <div className={styles.providerMainRow}>
                    <div className={styles.providerLeft}>
                      <GripVertical
                        size={15}
                        className={`${styles.providerGrip} ${canReorder ? '' : styles.providerGripMuted}`}
                      />
                      <span className={styles.providerAvatar} aria-hidden="true">
                        {iconKey ? (
                          <img
                            className={styles.providerIcon}
                            src={`./tray-tooltip/${iconKey}.svg`}
                            alt=""
                          />
                        ) : (
                          monogramOf(provider.name)
                        )}
                      </span>
                      <div className={styles.providerMeta}>
                        <strong>{provider.name}</strong>
                        <span className={`${styles.badge} ${isOAuth ? styles.badgeAccent : ''}`}>
                          {isOAuth ? t('providers.oauthBadge') : t('providers.apiKeyBadge')}
                        </span>
                        {hasEnvKey && (
                          <span className={styles.badge}>{t('providers.envBadge')}</span>
                        )}
                      </div>
                    </div>

                    <div className={styles.providerRight}>
                      {!isOAuth &&
                        (hasEnvKey ? (
                          <Tooltip
                            placement="top-end"
                            title={`${envKeyName}: ${t('providers.envKeyDescription')}`}
                            className={styles.providerKeyField}
                          >
                            <SecretField
                              readOnly
                              ariaLabel={`${provider.name} ${t('providers.apiKey')}`}
                              value={environmentApiKeys[envKeyName ?? ''] ?? ''}
                              placeholder={t('providers.envKeyPlaceholder')}
                            />
                          </Tooltip>
                        ) : (
                          <div className={styles.providerKeyField}>
                            <SecretField
                              ariaLabel={`${provider.name} ${t('providers.apiKey')}`}
                              placeholder={t('providers.apiKey')}
                              value={provider.apiKey ?? ''}
                              normalize={(value) => value.trim()}
                              onChange={(value) =>
                                updateProvider(provider.name, (current) => ({
                                  ...current,
                                  apiKey: value || null,
                                }))
                              }
                            />
                          </div>
                        ))}
                      <Switch
                        checked={provider.enabled}
                        ariaLabel={`${provider.name} ${t('providers.enabled')}`}
                        onChange={(enabled) =>
                          updateProvider(provider.name, (current) => ({ ...current, enabled }))
                        }
                      />
                    </div>
                  </div>

                  {showCapabilityRow && (
                    <div className={styles.providerCapabilities}>
                      {isOAuth && (
                        <div className={styles.capabilityItem}>
                          <span>{t('providers.refreshToken')}</span>
                          <Switch
                            checked={provider.refreshToken}
                            ariaLabel={`${provider.name} ${t('providers.refreshToken')}`}
                            onChange={(refreshToken) =>
                              updateProvider(provider.name, (current) => ({
                                ...current,
                                refreshToken,
                              }))
                            }
                          />
                        </div>
                      )}
                      {supportsWarmWindow && (
                        <div className={styles.capabilityItem}>
                          <span>{t('providers.warmWindow')}</span>
                          <Switch
                            checked={warmWindowEnabled}
                            ariaLabel={`${provider.name} ${t('providers.warmWindow')}`}
                            onChange={(startWindowAfterReset) =>
                              updateProvider(provider.name, (current) => ({
                                ...current,
                                startWindowAfterReset,
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}
