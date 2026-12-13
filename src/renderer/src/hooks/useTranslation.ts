import { useCallback } from 'react'
import {
  resolveInitialLocale,
  type TranslationKey,
  type TranslationParams,
  translate,
} from '@renderer/i18n'
import { useAppSelector } from '@renderer/state/useAppStore'

export const useTranslation = () => {
  const initialized = useAppSelector((state) => state.initialized)
  const configuredLocale = useAppSelector((state) => state.settings.uiLanguage)
  const locale = initialized ? configuredLocale : resolveInitialLocale()

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams): string => translate(locale, key, params),
    [locale],
  )

  return { t, locale }
}
