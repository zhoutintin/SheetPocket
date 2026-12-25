export type Theme = 'light' | 'dark'
export type Locale = 'en' | 'zh'

export interface AppPreferences {
  theme: Theme
  locale: Locale
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'light',
  locale: 'en'
}

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark'
}

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'zh'
}

export function normalizePreferences(
  raw: Partial<AppPreferences> | null | undefined
): AppPreferences {
  return {
    theme: isTheme(raw?.theme) ? raw.theme : DEFAULT_PREFERENCES.theme,
    locale: isLocale(raw?.locale) ? raw.locale : DEFAULT_PREFERENCES.locale
  }
}

export function windowChrome(theme: Theme): {
  backgroundColor: string
  overlayColor: string
  symbolColor: string
} {
  if (theme === 'dark') {
    return {
      backgroundColor: '#121714',
      overlayColor: '#121714',
      symbolColor: '#D5E0D8'
    }
  }
  return {
    backgroundColor: '#F5F7F4',
    overlayColor: '#F5F7F4',
    symbolColor: '#33423A'
  }
}
