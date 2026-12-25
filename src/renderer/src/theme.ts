import { useSyncExternalStore } from 'react'
import {
  DEFAULT_PREFERENCES,
  isLocale,
  isTheme,
  type AppPreferences,
  type Theme
} from '@shared/prefs'

const PREFS_KEY = 'sheetpocket.prefs'

let currentTheme: Theme = DEFAULT_PREFERENCES.theme
const listeners = new Set<() => void>()

export function applyDocumentTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.style.colorScheme = theme
}

export function getTheme(): Theme {
  return currentTheme
}

export function setThemeState(theme: Theme): void {
  applyDocumentTheme(theme)
  if (currentTheme === theme) return
  currentTheme = theme
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, getTheme)
}

export function readCachedPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_PREFERENCES
    const parsed = JSON.parse(raw) as Partial<AppPreferences>
    return {
      theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_PREFERENCES.theme,
      locale: isLocale(parsed.locale) ? parsed.locale : DEFAULT_PREFERENCES.locale
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function cachePreferences(theme: Theme, locale: string): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ theme, locale }))
  } catch {
    // Ignore storage failures; settings.json remains the source of truth.
  }
}
