import type { ResolvedTheme, ThemeMode } from '@shared/types'
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react'
import { createRendererLogger } from '@renderer/services/RendererLogger'
import { useAppSelector } from '@renderer/state/useAppStore'

interface ThemeContextValue {
  theme: ResolvedTheme
  configuredTheme: ThemeMode
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  configuredTheme: 'system',
})

const logger = createRendererLogger('ThemeProvider')

export const ThemeProvider = ({ children }: PropsWithChildren): React.JSX.Element => {
  const configuredTheme = useAppSelector((state) => state.settings.theme)
  const accentColor = useAppSelector((state) => state.settings.accentColor)
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  )
  const theme = configuredTheme === 'system' ? systemTheme : configuredTheme

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent): void => {
      setSystemTheme(event.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useLayoutEffect(() => {
    document.body.setAttribute('theme-mode', theme)
    document.documentElement.style.colorScheme = theme
    void window.app.setTheme(theme).catch((error: unknown) => {
      logger.warn('Native title-bar theme could not be synchronized.', error)
    })
  }, [theme])

  useLayoutEffect(() => {
    document.body.setAttribute('accent-color', accentColor)
  }, [accentColor])

  const value = useMemo(() => ({ theme, configuredTheme }), [theme, configuredTheme])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export const useTheme = (): ThemeContextValue => useContext(ThemeContext)
