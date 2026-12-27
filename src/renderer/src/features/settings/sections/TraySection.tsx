import { VISUAL_SCALE_LIMITS } from '@shared/constants'
import { BAR_PROVIDER_DESCRIPTORS } from '@shared/providers'
import type {
  IconLayoutMode,
  ProviderDescriptor,
  TooltipPosition,
  TrayIconLayoutSettings,
} from '@shared/types'
import { GripVertical, Minus, Monitor, Plus, RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSettingsCommands } from '@renderer/hooks/useSettingsCommands'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { useAppSelector } from '@renderer/state/useAppStore'
import { Button } from '@renderer/ui/Button'
import { SettingLabel, Tooltip } from '@renderer/ui/Feedback'
import { NumberField } from '@renderer/ui/Fields'
import { SegmentedControl } from '@renderer/ui/SegmentedControl'
import { Switch } from '@renderer/ui/Switch'
import styles from '../SettingsPage.module.css'
import {
  addBarProvider,
  maxBarWeightFor,
  removeBarProvider,
  reorderBarProviders,
  updateBarWeight,
} from '@renderer/utils/trayLayout'

const isInteractiveControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, button') !== null

export const TraySection = (): React.JSX.Element => {
  const settings = useAppSelector((state) => state.settings)
  const settingsCommands = useSettingsCommands()
  const { t } = useTranslation()
  const [layout, setLayout] = useState<TrayIconLayoutSettings>(settings.visual.iconLayout)
  const [draggingOverIcon, setDraggingOverIcon] = useState(false)
  const [draggingOverShelf, setDraggingOverShelf] = useState(false)
  const [dropTargetBar, setDropTargetBar] = useState<string | null>(null)

  useEffect(() => setLayout(settings.visual.iconLayout), [settings.visual.iconLayout])

  const changeTrayIcon = (showTrayIcon: boolean): void => {
    void settingsCommands.saveSettings({
      showTrayIcon,
      ...(showTrayIcon ? {} : { minimizeToTrayOnClose: false, startMinimized: false }),
    })
  }

  const changeMinimizeToTray = (minimizeToTrayOnClose: boolean): void => {
    void settingsCommands.saveSettings({
      minimizeToTrayOnClose,
      ...(minimizeToTrayOnClose ? { showTrayIcon: true } : {}),
    })
  }

  const changeStartMinimized = (startMinimized: boolean): void => {
    void settingsCommands.saveSettings({
      startMinimized,
      ...(startMinimized ? { showTrayIcon: true } : {}),
    })
  }

  const changeTooltipScale = (delta: number): void => {
    const direction = delta > 0 ? 1 : -1
    const current = settings.visual.scale
    const step = direction > 0 ? (current < 150 ? 10 : 50) : current <= 150 ? 10 : 50
    const scale = Math.min(
      VISUAL_SCALE_LIMITS.max,
      Math.max(VISUAL_SCALE_LIMITS.min, current + direction * step),
    )
    void settingsCommands.saveSettings({ visual: { ...settings.visual, scale } })
  }

  const saveLayout = (iconLayout: TrayIconLayoutSettings): void => {
    setLayout(iconLayout)
    void settingsCommands.saveSettings({ visual: { ...settings.visual, iconLayout } })
  }

  const placedProviders = Object.keys(layout.bars)
    .map((name) => BAR_PROVIDER_DESCRIPTORS.find((provider) => provider.name === name))
    .filter((provider): provider is ProviderDescriptor => provider !== undefined)

  const availableProviders = BAR_PROVIDER_DESCRIPTORS.filter(
    (provider) => layout.bars[provider.name] === undefined,
  )

  const totalWeight = placedProviders.reduce(
    (sum, provider) => sum + (layout.bars[provider.name] ?? 0),
    0,
  )
  const remainingWeight = Math.max(0, 100 - totalWeight)

  const addProvider = (providerName: string, insertIndex?: number): void => {
    const bars = addBarProvider(layout.bars, providerName, insertIndex)
    if (bars !== layout.bars) saveLayout({ ...layout, bars })
  }

  const removeProvider = (providerName: string): void => {
    const bars = removeBarProvider(layout.bars, providerName)
    if (bars !== layout.bars) saveLayout({ ...layout, bars })
  }

  const reorderPlaced = (sourceName: string, targetName: string): void => {
    const bars = reorderBarProviders(layout.bars, sourceName, targetName)
    if (bars !== layout.bars) saveLayout({ ...layout, bars })
  }

  let offset = 0
  const previewBars = placedProviders.map((provider) => {
    const weight = layout.bars[provider.name] ?? 0
    const bar = { provider, weight, offset }
    offset += weight
    return bar
  })

  return (
    <>
      <header className={styles.pageHeader}>
        <div className={styles.pageTitleGroup}>
          <h1>{t('settings.tray')}</h1>
          <p>{t('settings.trayDescription')}</p>
        </div>
      </header>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.traySettings')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('settings.showTrayIcon')}
              description={t('settings.showTrayIconDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.showTrayIcon')}
                checked={settings.showTrayIcon}
                onChange={changeTrayIcon}
              />
            </div>
          </div>
          <div className={`${styles.row} ${settings.showTrayIcon ? '' : styles.rowDisabled}`}>
            <SettingLabel
              title={t('settings.minimizeToTrayOnClose')}
              description={t('settings.minimizeToTrayOnCloseDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.minimizeToTrayOnClose')}
                checked={settings.minimizeToTrayOnClose}
                disabled={!settings.showTrayIcon}
                onChange={changeMinimizeToTray}
              />
            </div>
          </div>
          <div className={`${styles.row} ${settings.showTrayIcon ? '' : styles.rowDisabled}`}>
            <SettingLabel
              title={t('settings.startMinimized')}
              description={t('settings.startMinimizedDescription')}
            />
            <div className={styles.control}>
              <Switch
                ariaLabel={t('settings.startMinimized')}
                checked={settings.startMinimized}
                disabled={!settings.showTrayIcon}
                onChange={changeStartMinimized}
              />
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.tooltip')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('icon.tooltipPosition')}
              description={t('icon.tooltipPositionDescription')}
            />
            <div className={styles.control}>
              <SegmentedControl<TooltipPosition>
                value={settings.visual.position}
                options={[
                  { value: 'auto', label: t('icon.tooltipPositions.auto') },
                  { value: 'above', label: t('icon.tooltipPositions.above') },
                  { value: 'below', label: t('icon.tooltipPositions.below') },
                ]}
                onChange={(position) =>
                  void settingsCommands.saveSettings({ visual: { ...settings.visual, position } })
                }
              />
            </div>
          </div>
          <div className={styles.row}>
            <SettingLabel
              title={t('icon.tooltipScale')}
              description={t('icon.tooltipScaleDescription')}
            />
            <div className={styles.stepper}>
              <Tooltip title={t('settings.zoomOut')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.zoomOut')}
                  disabled={settings.visual.scale <= VISUAL_SCALE_LIMITS.min}
                  icon={<Minus size={14} />}
                  onClick={() => changeTooltipScale(-50)}
                />
              </Tooltip>
              <span className={styles.stepperValue}>{settings.visual.scale}%</span>
              <Tooltip title={t('settings.zoomIn')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.zoomIn')}
                  disabled={settings.visual.scale >= VISUAL_SCALE_LIMITS.max}
                  icon={<Plus size={14} />}
                  onClick={() => changeTooltipScale(50)}
                />
              </Tooltip>
              <Tooltip placement="top-end" title={t('settings.resetZoom')}>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('settings.resetZoom')}
                  disabled={settings.visual.scale === VISUAL_SCALE_LIMITS.default}
                  icon={<RotateCcw size={13} />}
                  onClick={() =>
                    void settingsCommands.saveSettings({
                      visual: { ...settings.visual, scale: VISUAL_SCALE_LIMITS.default },
                    })
                  }
                />
              </Tooltip>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.groupSection}>
        <div className={styles.groupHeader}>
          <h2 className={styles.groupTitle}>{t('settings.icon')}</h2>
        </div>
        <div className={styles.card}>
          <div className={styles.row}>
            <SettingLabel
              title={t('icon.layoutMode')}
              description={t('icon.layoutModeDescription')}
            />
            <div className={styles.control}>
              <SegmentedControl<IconLayoutMode>
                value={layout.mode}
                options={[
                  {
                    value: 'auto',
                    label: (
                      <span className={styles.segmentedOption}>
                        <Monitor size={14} />
                        {t('icon.layoutModes.auto')}
                      </span>
                    ),
                  },
                  {
                    value: 'manual',
                    label: (
                      <span className={styles.segmentedOption}>
                        <SlidersHorizontal size={14} />
                        {t('icon.layoutModes.manual')}
                      </span>
                    ),
                  },
                ]}
                onChange={(mode) => saveLayout({ ...layout, mode })}
              />
            </div>
          </div>

          {layout.mode === 'manual' && (
            <div className={styles.iconComposer}>
              <div className={styles.composerColumn}>
                <div className={styles.composerLabelRow}>
                  <span>{t('icon.availableProviders')}</span>
                </div>
                <aside
                  className={`${styles.barShelf} ${draggingOverShelf ? styles.barShelfActive : ''}`}
                  onDragOver={(event) => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (!draggingOverShelf) setDraggingOverShelf(true)
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDraggingOverShelf(false)
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDraggingOverShelf(false)
                    setDropTargetBar(null)
                    const token = event.dataTransfer.getData('text/plain')
                    if (token.startsWith('placed:')) removeProvider(token.slice('placed:'.length))
                  }}
                >
                  {availableProviders.map((provider) => (
                    <button
                      key={provider.name}
                      type="button"
                      draggable
                      className={styles.barShelfItem}
                      onClick={() => addProvider(provider.name)}
                      onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move'
                        event.dataTransfer.setData('text/plain', `shelf:${provider.name}`)
                      }}
                      onDragEnd={() => {
                        setDraggingOverIcon(false)
                        setDraggingOverShelf(false)
                        setDropTargetBar(null)
                      }}
                    >
                      <GripVertical className={styles.iconBarGrip} size={14} />
                      <span>{provider.name}</span>
                    </button>
                  ))}
                  {availableProviders.length === 0 && (
                    <span className={styles.barShelfEmpty}>{t('icon.shelfEmpty')}</span>
                  )}
                </aside>
              </div>

              <div className={styles.composerColumn}>
                <div className={styles.composerLabelRow}>
                  <span>{t('icon.previewTitle')}</span>
                  <span className={styles.composerWeight}>
                    {t('icon.totalWeight')}: {totalWeight}%
                  </span>
                </div>
                <section
                  aria-label={t('icon.previewTitle')}
                  className={`${styles.iconArea} ${draggingOverIcon ? styles.iconAreaActive : ''}`}
                  onDragOver={(event) => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (!draggingOverIcon) setDraggingOverIcon(true)
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDraggingOverIcon(false)
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault()
                    setDraggingOverIcon(false)
                    setDropTargetBar(null)
                    const token = event.dataTransfer.getData('text/plain')
                    if (token.startsWith('shelf:')) addProvider(token.slice('shelf:'.length))
                  }}
                >
                  {previewBars.length === 0 ? (
                    <span className={styles.iconAreaEmpty}>{t('icon.dropHint')}</span>
                  ) : (
                    previewBars.map(({ provider, weight, offset: top }, index) => {
                      const compact = weight < 11
                      const anchorBottom = compact && top + weight > 86
                      const barStyle = anchorBottom
                        ? { bottom: `${Math.max(0, 100 - (top + weight))}%`, height: `${weight}%` }
                        : { top: `${top}%`, height: `${weight}%` }

                      return (
                        <article
                          key={provider.name}
                          draggable
                          className={[
                            styles.iconPreviewBar,
                            compact ? styles.iconPreviewBarCompact : '',
                            dropTargetBar === provider.name ? styles.iconPreviewBarDropTarget : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          style={barStyle}
                          onMouseDownCapture={(event) => {
                            event.currentTarget.draggable = !isInteractiveControl(event.target)
                          }}
                          onMouseUpCapture={(event) => {
                            event.currentTarget.draggable = true
                          }}
                          onDragStart={(event) => {
                            if (isInteractiveControl(event.target)) {
                              event.preventDefault()
                              return
                            }
                            event.dataTransfer.effectAllowed = 'move'
                            event.dataTransfer.setData('text/plain', `placed:${provider.name}`)
                          }}
                          onDragOver={(event) => {
                            event.preventDefault()
                            event.dataTransfer.dropEffect = 'move'
                            if (dropTargetBar !== provider.name) setDropTargetBar(provider.name)
                          }}
                          onDragLeave={(event) => {
                            if (
                              dropTargetBar === provider.name &&
                              !event.currentTarget.contains(event.relatedTarget as Node | null)
                            ) {
                              setDropTargetBar(null)
                            }
                          }}
                          onDrop={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            setDraggingOverIcon(false)
                            setDropTargetBar(null)
                            const token = event.dataTransfer.getData('text/plain')
                            if (token.startsWith('placed:')) {
                              reorderPlaced(token.slice('placed:'.length), provider.name)
                            } else if (token.startsWith('shelf:')) {
                              addProvider(token.slice('shelf:'.length), index)
                            }
                          }}
                          onDragEnd={(event) => {
                            event.currentTarget.draggable = true
                            setDraggingOverIcon(false)
                            setDraggingOverShelf(false)
                            setDropTargetBar(null)
                          }}
                        >
                          <span>{provider.name}</span>
                          <div className={styles.iconPreviewControls}>
                            <NumberField
                              className={styles.iconPreviewInput}
                              ariaLabel={provider.name}
                              min={1}
                              max={maxBarWeightFor(layout.bars, provider.name)}
                              value={weight}
                              onChange={(nextWeight) =>
                                saveLayout({
                                  ...layout,
                                  bars: updateBarWeight(layout.bars, provider.name, nextWeight),
                                })
                              }
                            />
                            <span className={styles.iconPreviewPercent} aria-hidden="true">
                              %
                            </span>
                            <button
                              type="button"
                              className={styles.iconRemoveButton}
                              aria-label={t('icon.removeBar')}
                              onClick={() => removeProvider(provider.name)}
                            >
                              <X size={12} />
                            </button>
                          </div>
                        </article>
                      )
                    })
                  )}
                  {remainingWeight > 0 && (
                    <div
                      className={styles.iconPreviewEmpty}
                      style={{ top: `${totalWeight}%`, height: `${remainingWeight}%` }}
                    />
                  )}
                </section>
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
