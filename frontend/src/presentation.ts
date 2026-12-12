import { createContext, useContext } from 'react'
import { createFormatters, type DateFormat, type Language, type NumberLocale } from './format'
import { english } from './translation'

export function createPresentation(
  language: Language,
  numberLocale: NumberLocale,
  dateFormat: DateFormat,
) {
  const t = (message: string, values?: Record<string, string | number>) => {
    const text = language === 'en' ? (english[message] ?? message) : message
    return values
      ? text.replace(/\{(\w+)\}/g, (match, name: string) => String(values[name] ?? match))
      : text
  }
  return {
    ...createFormatters(language, numberLocale, dateFormat),
    language,
    numberLocale,
    dateFormat,
    t,
  }
}

export const PresentationContext = createContext(createPresentation('fr', 'fr-FR', 'locale'))

export function usePresentation() {
  return useContext(PresentationContext)
}
