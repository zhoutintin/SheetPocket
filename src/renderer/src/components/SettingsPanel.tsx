import { useEffect, useRef } from 'react'
import type { Locale, Theme } from '@shared/prefs'
import { useI18n } from '../i18n'
import { setThemeState, useTheme } from '../theme'
import { CodexSlider } from './CodexSlider'

interface SettingsPanelProps {
  locale: Locale
  onThemeChange: (theme: Theme) => void
  onLocaleChange: (locale: Locale) => void
  onClose: () => void
}

export function SettingsPanel({
  locale,
  onThemeChange,
  onLocaleChange,
  onClose
}: SettingsPanelProps): React.JSX.Element {
  const { t } = useI18n()
  const theme = useTheme()
  const panelRef = useRef<HTMLDivElement>(null)
  const committedThemeRef = useRef(theme)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') onClose()
    }
    function onPointerDown(event: PointerEvent): void {
      const target = event.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if ((target as HTMLElement).closest?.('.settings-button')) return
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [onClose])

  return (
    <div
      ref={panelRef}
      className="settings-panel"
      role="dialog"
      aria-label={t('settings')}
    >
      <div className="settings-panel-head">
        <strong>{t('settings')}</strong>
      </div>
      <section className="settings-section">
        <div className="settings-label">{t('appearance')}</div>
        <CodexSlider
          value={theme === 'dark' ? 1 : 0}
          onPreview={(next) => {
            if (next === null) {
              setThemeState(committedThemeRef.current)
              return
            }
            setThemeState(next === 1 ? 'dark' : 'light')
          }}
          onChange={(next) => {
            const themeName = next === 1 ? 'dark' : 'light'
            committedThemeRef.current = themeName
            onThemeChange(themeName)
          }}
          leftLabel={t('light')}
          rightLabel={t('dark')}
          ariaLabel={t('appearance')}
          tone="theme"
        />
      </section>
      <section className="settings-section">
        <div className="settings-label">{t('language')}</div>
        <CodexSlider
          value={locale === 'en' ? 1 : 0}
          onChange={(next) => onLocaleChange(next === 1 ? 'en' : 'zh')}
          leftLabel={t('chinese')}
          rightLabel={t('english')}
          ariaLabel={t('language')}
          tone="language"
        />
      </section>
    </div>
  )
}
