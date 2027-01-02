// OLIMPO-106: interface languages. The Portuguese text is the key (gettext style), so each
// catalog has the same keys and a missing translation falls back to Portuguese.
// The language is read once when the app opens; changing it saves the choice and reloads,
// so texts built when a module loads also follow it. Stored data never changes language.
import { en } from './en'
import { es } from './es'
import { ptBR } from './pt-BR'

export const locales = ['pt-BR', 'en', 'es'] as const
export type Locale = typeof locales[number]
export const LOCALE_STORAGE_KEY = 'olimpo:locale'
export const DEFAULT_LOCALE: Locale = 'pt-BR'
export const localeNames: Record<Locale, string> = { 'pt-BR': 'Português', en: 'English', es: 'Español' }
export const catalogs: Record<Locale, Record<string, string>> = { 'pt-BR': ptBR, en, es }

export function matchLocale(tag: string | null | undefined): Locale | undefined {
  const value = (tag ?? '').trim().toLowerCase()
  if (value.startsWith('pt')) return 'pt-BR'
  if (value === 'en' || value.startsWith('en-')) return 'en'
  if (value === 'es' || value.startsWith('es-')) return 'es'
  return undefined
}

// Order: ?lang= in the address (used by screenshots and browser tests), the saved choice,
// the device languages, then Portuguese.
export function detectLocale({ query, stored, languages }: { query?: string | null; stored?: string | null; languages?: readonly string[] }): Locale {
  return matchLocale(query) ?? matchLocale(stored) ?? (languages ?? []).map(matchLocale).find((locale) => locale !== undefined) ?? DEFAULT_LOCALE
}

function readStored(): string | null {
  try { return window.localStorage.getItem(LOCALE_STORAGE_KEY) } catch { return null }
}

function saveLocale(locale: Locale) {
  try { window.localStorage.setItem(LOCALE_STORAGE_KEY, locale) } catch { /* Storage can be unavailable. */ }
}

function initialLocale(): Locale {
  // Outside a browser (unit tests, build) the interface is Portuguese, whatever the machine language.
  if (typeof document === 'undefined' || typeof window === 'undefined') return DEFAULT_LOCALE
  const query = new URLSearchParams(window.location.search).get('lang')
  const locale = detectLocale({ query, stored: readStored(), languages: navigator.languages?.length ? navigator.languages : [navigator.language] })
  if (matchLocale(query)) saveLocale(locale)
  return locale
}

let current: Locale = initialLocale()

export const getLocale = (): Locale => current

// Tests only: the app itself changes language through changeLocale, which reloads.
export function setLocaleForTests(locale: Locale) { current = locale }

export function t(key: string, vars?: Record<string, string | number>): string {
  const template = catalogs[current][key] ?? key
  return vars ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : template
}

// For texts that come from stored data (seed messages): translated when the catalog knows them.
export const translateKnown = (text: string): string => catalogs[current][text] ?? text

/** Said just before the page reloads: what must survive it is put away now. */
export const LOCALE_CHANGE_EVENT = 'olimpo:locale-change'
export function changeLocale(locale: Locale) {
  if (locale === current) return
  saveLocale(locale)
  const url = new URL(window.location.href)
  url.searchParams.delete('lang')
  window.dispatchEvent(new Event(LOCALE_CHANGE_EVENT))
  window.location.replace(url.toString())
}

export function applyDocumentLocale() {
  document.documentElement.lang = current
}
