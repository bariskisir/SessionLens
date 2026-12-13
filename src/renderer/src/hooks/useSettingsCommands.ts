import type { AppSettingsPatch } from '@shared/types'
import { useCallback } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { appStore } from '@renderer/state/AppStore'
import { SettingsPersistenceQueue } from '@renderer/state/SettingsPersistenceQueue'
import { useToast } from '@renderer/ui/Toast'

const logger = createRendererLogger('SettingsCommands')
const persistenceQueue = new SettingsPersistenceQueue()

export const useSettingsCommands = () => {
  const { showError } = useToast()
  const { t } = useTranslation()

  const saveSettingsWithResult = useCallback(
    async (patch: AppSettingsPatch): Promise<boolean> => {
      try {
        const saved = await persistenceQueue.enqueue(patch, window.app.saveSettings)
        appStore.setSettings(saved)
        document.documentElement.lang = saved.uiLanguage
        return true
      } catch (error) {
        logger.error('Settings could not be saved.', error)
        showError(t('errors.generic'))
        return false
      }
    },
    [showError, t],
  )

  const saveSettings = useCallback(
    async (patch: AppSettingsPatch): Promise<void> => {
      await saveSettingsWithResult(patch)
    },
    [saveSettingsWithResult],
  )

  return { saveSettings, saveSettingsWithResult }
}
