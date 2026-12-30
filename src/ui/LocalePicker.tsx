import { changeLocale, getLocale, localeNames, locales, t, type Locale } from '../i18n/index'

export default function LocalePicker() {
  return <label className="locale-picker"><span className="sr-only">{getLocale() === 'en' ? 'Language' : `${t('Idioma')} · Language`}</span><span aria-hidden="true">🌐</span><select value={getLocale()} onChange={(event) => changeLocale(event.target.value as Locale)}>{locales.map((locale) => <option key={locale} value={locale} lang={locale}>{localeNames[locale]}</option>)}</select></label>
}
