import { useCallback } from 'react'
import { useTranslation } from '@renderer/hooks/useTranslation'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { useToast } from '@renderer/ui/Toast'

const logger = createRendererLogger('DesktopCommands')

export const useDesktopCommands = () => {
  const { showError, showInfo } = useToast()
  const { t } = useTranslation()

  const openExternal = useCallback(
    async (url: string): Promise<void> => {
      try {
        await window.app.openExternal(url)
      } catch (error) {
        logger.error('External URL could not be opened.', error)
        showError(t('errors.generic'))
      }
    },
    [showError, t],
  )

  const openLogsDirectory = useCallback(async (): Promise<void> => {
    try {
      await window.app.openLogsDirectory()
    } catch (error) {
      logger.error('Log directory could not be opened.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const checkForUpdates = useCallback(async (): Promise<void> => {
    try {
      await window.app.checkForUpdates()
    } catch (error) {
      logger.error('Application update check failed.', error)
      showError(t('settings.updateError'))
    }
  }, [showError, t])

  const installUpdate = useCallback(async (): Promise<void> => {
    try {
      await window.app.installUpdate()
    } catch (error) {
      logger.error('Downloaded application update could not be installed.', error)
      showError(t('errors.generic'))
    }
  }, [showError, t])

  const requestUsageRefresh = useCallback(async (): Promise<void> => {
    try {
      await window.app.requestUsageRefresh()
      showInfo(t('settings.refreshStarted'))
    } catch (error) {
      logger.error('Manual usage refresh failed.', error)
      showError(t('errors.generic'))
    }
  }, [showError, showInfo, t])

  const sendTestNotification = useCallback(async (): Promise<void> => {
    try {
      await window.app.sendTestNotification()
      showInfo(t('settings.testNotificationSent'))
    } catch (error) {
      logger.error('Test notification could not be sent.', error)
      showError(t('errors.generic'))
    }
  }, [showError, showInfo, t])

  return {
    checkForUpdates,
    installUpdate,
    openExternal,
    openLogsDirectory,
    requestUsageRefresh,
    sendTestNotification,
  }
}
