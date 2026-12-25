import type { RefObject } from 'react'
import { GitBranch, History, Search, Settings, X } from 'lucide-react'
import type { VcsDetection, WorkspaceSnapshot } from '@shared/types'
import { useI18n } from '../i18n'
import { BrandMark } from './BrandMark'

interface TopBarProps {
  snapshot: WorkspaceSnapshot | null
  detection: VcsDetection | null
  searchValue: string
  onSearchChange: (value: string) => void
  searchInputRef: RefObject<HTMLInputElement | null>
  searchEnabled: boolean
  showSearch: boolean
  showUpdate: boolean
  onUpdate: () => void
  settingsOpen: boolean
  onToggleSettings: () => void
}

export function TopBar({
  detection,
  searchValue,
  onSearchChange,
  searchInputRef,
  searchEnabled,
  showSearch,
  showUpdate,
  onUpdate,
  settingsOpen,
  onToggleSettings
}: TopBarProps): React.JSX.Element {
  const { t, localize } = useI18n()
  const targets = detection?.targets ?? []
  const onlyTarget = targets.length === 1 ? targets[0] : null
  const updateLabel = onlyTarget
    ? onlyTarget.kind === 'git'
      ? t('updateGit')
      : t('updateSvn')
    : t('update')
  const targetBlocked = onlyTarget?.state === 'blocked'

  return (
    <header className={`titlebar ${showSearch ? '' : 'titlebar-bare'}`}>
      <div className="titlebar-brand">
        <BrandMark size={30} className="brand-mark" />
        <span className="wordmark">SheetPocket</span>
      </div>

      {showSearch ? (
        <div className={`searchbox ${searchValue ? 'has-value' : ''}`}>
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input
            ref={searchInputRef}
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (searchValue) onSearchChange('')
                else event.currentTarget.blur()
              }
            }}
            disabled={!searchEnabled}
            placeholder={searchEnabled ? t('searchPlaceholder') : t('searchDisabled')}
            aria-label={t('searchAria')}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={512}
          />
          {searchValue ? (
            <button
              type="button"
              className="search-clear"
              aria-label={t('clearSearch')}
              title={t('clearSearch')}
              onClick={() => {
                onSearchChange('')
                searchInputRef.current?.focus()
              }}
            >
              <X size={15} aria-hidden="true" />
            </button>
          ) : (
            <kbd className="shortcut-hint" aria-hidden="true">
              Ctrl K
            </kbd>
          )}
        </div>
      ) : (
        <div className="titlebar-center-spacer" />
      )}

      <div className="titlebar-actions">
        {showUpdate ? (
          <button
            type="button"
            className={`update-button ${targetBlocked ? 'is-blocked' : ''}`}
            onClick={onUpdate}
            title={
              onlyTarget
                ? onlyTarget.state === 'blocked'
                  ? localize(onlyTarget.blockedReason) || t('updateUnavailable')
                  : t('updateRepo', { path: onlyTarget.repoRoot })
                : t('detectAndUpdate')
            }
          >
            {onlyTarget?.kind === 'svn' ? (
              <History size={15} aria-hidden="true" />
            ) : (
              <GitBranch size={15} aria-hidden="true" />
            )}
            <span>{updateLabel}</span>
          </button>
        ) : null}
        <button
          type="button"
          className={`settings-button ${settingsOpen ? 'is-open' : ''}`}
          aria-label={t('settings')}
          title={t('settings')}
          aria-expanded={settingsOpen}
          aria-haspopup="dialog"
          onClick={onToggleSettings}
        >
          <Settings size={16} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
