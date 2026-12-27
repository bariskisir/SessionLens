import type { AppSettings, AppSettingsPatch } from '@shared/types'
import { useCallback } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import {
  applySettingsPatch,
  SettingsPersistenceQueue,
} from '@renderer/state/SettingsPersistenceQueue'
import { useToast } from '@renderer/ui/Toast'

const logger = createRendererLogger('SettingsCommands')
const persistenceQueue = new SettingsPersistenceQueue()

let latestGeneration = 0
let inFlightWrites = 0
let lastConfirmedSettings: AppSettings | null = null

export type SettingsPatchBuilder = (current: AppSettings) => AppSettingsPatch

export const useSettingsCommands = () => {
  const { showError } = useToast()
  const { t } = useTranslation()

  const updateSettingsWithResult = useCallback(
    async (buildPatch: SettingsPatchBuilder): Promise<boolean> => {
      const current = appStore.getState().settings
      const patch = buildPatch(current)
      if (Object.keys(patch).length === 0) return true

      if (inFlightWrites === 0) lastConfirmedSettings = current
      inFlightWrites += 1
      const generation = ++latestGeneration

      const optimistic = applySettingsPatch(current, patch)
      appStore.setSettings(optimistic)
      document.documentElement.lang = optimistic.uiLanguage

      try {
        const saved = await persistenceQueue.enqueue(patch, window.app.saveSettings)
        lastConfirmedSettings = saved
        if (generation === latestGeneration) {
          appStore.setSettings(saved)
          document.documentElement.lang = saved.uiLanguage
        }
        return true
      } catch (error) {
        logger.error('Settings could not be saved.', error)
        if (generation === latestGeneration && lastConfirmedSettings !== null) {
          appStore.setSettings(lastConfirmedSettings)
          document.documentElement.lang = lastConfirmedSettings.uiLanguage
        }
        showError(t('errors.generic'))
        return false
      } finally {
        inFlightWrites = Math.max(0, inFlightWrites - 1)
        if (inFlightWrites === 0) lastConfirmedSettings = null
      }
    },
    [showError, t],
  )

  const updateSettings = useCallback(
    async (buildPatch: SettingsPatchBuilder): Promise<void> => {
      await updateSettingsWithResult(buildPatch)
    },
    [updateSettingsWithResult],
  )

  const saveSettingsWithResult = useCallback(
    (patch: AppSettingsPatch): Promise<boolean> => updateSettingsWithResult(() => patch),
    [updateSettingsWithResult],
  )

  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<void> => {
      await saveSettingsWithResult(patch)
    },
    [saveSettingsWithResult],
  )

  return { saveSettings, saveSettingsWithResult, updateSettings, updateSettingsWithResult }
}
