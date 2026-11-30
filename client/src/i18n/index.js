import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

/*
 * UI text (M-141, §2.15). English is bundled; Spanish and French load on demand. Other world languages
 * load their Homepage CMS and translated bundles dynamically from /landing and fall back to English
 * for secondary keys. In development and test, en/es/fr have no fallback so missing keys error loudly.
 */
const bundled = import.meta.glob('./locales/en/*.json', { eager: true, import: 'default' })
const onDemand = import.meta.glob(['./locales/*/*.json', '!./locales/en/*.json'], { import: 'default' })

const fileParts = (path) => path.match(/locales\/(\w+)\/(\w+)\.json$/).slice(1)

export const LANGUAGES = [...new Set(Object.keys({ ...bundled, ...onDemand }).map((path) => fileParts(path)[0]))].sort()
export const NAMESPACES = Object.keys(bundled).map((path) => fileParts(path)[1])
const DEFAULT_LANGUAGE = 'en'
const RTL_LANGUAGES = new Set(['ar', 'dv', 'fa', 'he', 'ps', 'sd', 'ug', 'ur', 'yi'])
const appliedSignatures = new Map()

/** Whether `language` is written right-to-left (Urdu, Arabic, Persian, Hebrew, etc.). */
export const isRtlLanguage = (language) => RTL_LANGUAGES.has(String(language ?? '').slice(0, 2).toLowerCase())

const backend = {
  type: 'backend',
  init() {},
  read(language, namespace, callback) {
    const load = onDemand[`./locales/${language}/${namespace}.json`]
    if (!load) {
      if (!LANGUAGES.includes(language)) return callback(null, {})
      return callback(new Error(`No ${language}/${namespace} translations`), false)
    }
    load().then(
      (data) => callback(null, data),
      (error) => callback(error, false),
    )
    return undefined
  },
}

/** The browser's language when it is one of ours (M-135), else English. */
export function browserLanguage() {
  const preferred = (navigator.languages ?? [navigator.language]).map((tag) => tag.slice(0, 2).toLowerCase())
  return preferred.find((language) => LANGUAGES.includes(language)) ?? DEFAULT_LANGUAGE
}

/** Endonym with a capital first letter ("Español", "Français", "日本語"). */
export function languageName(language) {
  try {
    const name = new Intl.DisplayNames([language], { type: 'language' }).of(language) ?? language
    return name.charAt(0).toLocaleUpperCase(language) + name.slice(1)
  } catch {
    try {
      const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(language) ?? language
      return name.charAt(0).toUpperCase() + name.slice(1)
    } catch {
      return language.toUpperCase()
    }
  }
}

/** Endonym and UI-locale label for a language code (used by the searchable all-languages picker). */
export function languageLabels(code, uiLanguage = 'en') {
  const nativeName = languageName(code)
  let uiName = nativeName
  try {
    uiName = new Intl.DisplayNames([uiLanguage], { type: 'language' }).of(code) ?? nativeName
  } catch {
    uiName = nativeName
  }
  return { code, nativeName, uiName }
}

/** Applies Homepage CMS & translated resources from `GET /landing` into i18next without redundant re-writes. */
export function applyCmsResources(language, cms) {
  if (!cms || !language) return
  const signature = JSON.stringify(cms)
  if (appliedSignatures.get(language) === signature) return
  appliedSignatures.set(language, signature)
  for (const [namespace, data] of Object.entries(cms)) {
    if (data && typeof data === 'object') {
      i18n.addResourceBundle(language, namespace, data, true, true)
    }
  }
}

function applyDocumentLanguage(lng) {
  document.documentElement.lang = lng
  document.documentElement.dir = isRtlLanguage(lng) ? 'rtl' : 'ltr'
}

export function initI18n(language) {
  i18n.on('languageChanged', applyDocumentLanguage)
  const initial = /^[a-z]{2}$/.test(language) ? language : DEFAULT_LANGUAGE
  applyDocumentLanguage(initial)
  return i18n
    .use(backend)
    .use(initReactI18next)
    .init({
      resources: { en: Object.fromEntries(Object.entries(bundled).map(([path, data]) => [fileParts(path)[1], data])) },
      partialBundledLanguages: true,
      lng: initial,
      load: 'languageOnly',
      fallbackLng: (code) => (LANGUAGES.includes(code) ? (import.meta.env.DEV ? [] : [DEFAULT_LANGUAGE]) : [DEFAULT_LANGUAGE]),
      ns: NAMESPACES,
      defaultNS: 'common',
      interpolation: { escapeValue: false },
      saveMissing: import.meta.env.DEV,
      saveMissingTo: 'current',
      missingKeyHandler: (languages, namespace, key) => {
        if (languages.some((lng) => LANGUAGES.includes(lng))) {
          console.error(`Missing i18n key ${namespace}:${key} (${languages.join(', ')})`)
        }
      },
      react: { useSuspense: false, bindI18nStore: 'added' },
    })
}

export default i18n
