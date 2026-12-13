import { APP_LOCALES } from '@shared/constants'
import type { AppLocale } from '@shared/types'
import de from './locales/de'
import en from './locales/en'
import es from './locales/es'
import fr from './locales/fr'
import ja from './locales/ja'
import ko from './locales/ko'
import pt from './locales/pt'
import ru from './locales/ru'
import tr from './locales/tr'
import zh from './locales/zh'

type WidenLocale<T> = T extends string ? string : { [Key in keyof T]: WidenLocale<T[Key]> }
export type LocaleDictionary = WidenLocale<typeof en>

type JoinPath<Prefix extends string, Key extends string> = Prefix extends ''
  ? Key
  : `${Prefix}.${Key}`

type LeafPaths<T, Prefix extends string = ''> = {
  [Key in keyof T & string]: T[Key] extends string
    ? JoinPath<Prefix, Key>
    : LeafPaths<T[Key], JoinPath<Prefix, Key>>
}[keyof T & string]

export type TranslationKey = LeafPaths<typeof en>
export type TranslationParams = Record<string, string | number | undefined>

export const LOCALE_RESOURCES: Record<AppLocale, LocaleDictionary> = {
  en,
  tr,
  de,
  fr,
  pt,
  zh,
  es,
  ru,
  ja,
  ko,
}

const lookupKey = (dictionary: LocaleDictionary, key: string): string | null => {
  let current: unknown = dictionary
  for (const segment of key.split('.')) {
    if (typeof current !== 'object' || current === null || !(segment in current)) return null
    current = (current as Record<string, unknown>)[segment]
  }
  return typeof current === 'string' ? current : null
}

export const translate = (
  locale: AppLocale,
  key: TranslationKey,
  params?: TranslationParams,
): string => {
  const template = lookupKey(LOCALE_RESOURCES[locale], key) ?? lookupKey(en, key) ?? key
  if (!params) return template
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const value = params[name]
    return value === undefined ? '' : String(value)
  })
}

export const resolveInitialLocale = (navigatorLanguage?: string): AppLocale => {
  const source = navigatorLanguage ?? (typeof navigator !== 'undefined' ? navigator.language : 'en')
  const candidate = source.split('-')[0]
  return APP_LOCALES.find((locale) => locale === candidate) ?? 'en'
}
