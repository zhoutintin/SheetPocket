import type { RefObject } from 'react'
import { GitBranch, History, Search, X } from 'lucide-react'
import type { VcsDetection, WorkspaceSnapshot } from '@shared/types'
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
}

export function TopBar({
  detection,
  searchValue,
  onSearchChange,
  searchInputRef,
  searchEnabled,
  showSearch,
  showUpdate,
  onUpdate
}: TopBarProps): React.JSX.Element {
  const targets = detection?.targets ?? []
  const onlyTarget = targets.length === 1 ? targets[0] : null
  const updateLabel = onlyTarget
    ? `${onlyTarget.kind === 'git' ? 'Git' : 'SVN'} 更新`
    : '更新'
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
            placeholder={searchEnabled ? '搜索所有表格内容…' : '当前没有可搜索的表格'}
            aria-label="搜索所有表格内容"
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
              aria-label="清空搜索"
              title="清空搜索"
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
                  ? onlyTarget.blockedReason ?? '暂时无法更新'
                  : `更新 ${onlyTarget.repoRoot}`
                : '检测并更新 Git 或 SVN 工作区'
            }
          >
            {onlyTarget?.kind === 'svn' ? (
              <History size={15} aria-hidden="true" />
            ) : (
              <GitBranch size={15} aria-hidden="true" />
            )}
            <span>{updateLabel}</span>
          </button>
        ) : (
          <span className="titlebar-actions-spacer" />
        )}
      </div>
    </header>
  )
}
