import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  ChevronRight,
  EyeOff,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  Search,
  SearchX,
  TriangleAlert,
  X
} from 'lucide-react'
import type {
  SearchHit,
  SheetSummary,
  WorkbookSummary,
  WorkspaceSnapshot
} from '@shared/types'
import { formatDirectory, formatNumber, normalizeDisplayText, pluralSheets } from '../format'
import type { SearchViewState } from '../types'

interface SidebarProps {
  snapshot: WorkspaceSnapshot
  selectedId: string | null
  activeSheetIndex: number | null
  onSelectWorkbook: (id: string) => void
  onOpenSheet: (workbookId: string, sheetIndex: number) => void
  onChoose: () => void
  onRefresh: () => void
  refreshing: boolean
  searchMode: boolean
  searchQuery: string
  search: SearchViewState
  onOpenHit: (hit: SearchHit) => void
  onLoadMore: () => void
  onRetrySearch: () => void
  onShowIssues: () => void
  filter: string
  onFilterChange: (value: string) => void
  filterInputRef: RefObject<HTMLInputElement | null>
}

type TreeItem =
  | { type: 'group'; key: string; directory: string; count: number }
  | {
      type: 'workbook'
      key: string
      workbook: WorkbookSummary
      sheets: SheetSummary[]
      expanded: boolean
      expandable: boolean
    }
  | { type: 'sheet'; key: string; workbook: WorkbookSummary; sheet: SheetSummary }

interface TreeModel {
  items: TreeItem[]
  workbookCount: number
  sheetCount: number
}

function buildTreeItems(
  workbooks: WorkbookSummary[],
  filter: string,
  expanded: Set<string>
): TreeModel {
  const needle = filter.trim().toLowerCase()
  const included: Array<{ workbook: WorkbookSummary; sheets: SheetSummary[] }> = []

  for (const workbook of workbooks) {
    if (!needle) {
      included.push({
        workbook,
        sheets: workbook.state === 'ready' ? workbook.sheets : []
      })
      continue
    }
    if (workbook.relativePath.toLowerCase().includes(needle)) {
      // A workbook/folder name matched: keep every sheet, like the original tree.
      included.push({
        workbook,
        sheets: workbook.state === 'ready' ? workbook.sheets : []
      })
      continue
    }
    if (workbook.state !== 'ready') continue
    const matchingSheets = workbook.sheets.filter((sheet) =>
      sheet.name.toLowerCase().includes(needle)
    )
    if (matchingSheets.length > 0) {
      included.push({ workbook, sheets: matchingSheets })
    }
  }

  const directoryCounts = new Map<string, number>()
  for (const entry of included) {
    directoryCounts.set(
      entry.workbook.directory,
      (directoryCounts.get(entry.workbook.directory) ?? 0) + 1
    )
  }

  const items: TreeItem[] = []
  let previousDirectory: string | null = null
  let sheetCount = 0

  for (const { workbook, sheets } of included) {
    if (workbook.directory !== previousDirectory) {
      previousDirectory = workbook.directory
      items.push({
        type: 'group',
        key: `group:${workbook.directory}`,
        directory: workbook.directory,
        count: directoryCounts.get(workbook.directory) ?? 0
      })
    }
    sheetCount += sheets.length
    const expandable = sheets.length > 0
    const isExpanded = expandable && (needle ? true : expanded.has(workbook.id))
    items.push({
      type: 'workbook',
      key: `file:${workbook.id}`,
      workbook,
      sheets,
      expanded: isExpanded,
      expandable
    })
    if (!isExpanded) continue
    for (const sheet of sheets) {
      items.push({
        type: 'sheet',
        key: `sheet:${workbook.id}:${sheet.index}`,
        workbook,
        sheet
      })
    }
  }

  return { items, workbookCount: included.length, sheetCount }
}

function HighlightedName({
  text,
  query
}: {
  text: string
  query: string
}): React.JSX.Element {
  const needle = query.trim()
  if (!needle) return <>{text}</>
  const index = text.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, index)}
      <mark className="tree-mark">{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  )
}

interface HitGroup {
  workbookId: string
  workbookName: string
  relativePath: string
  hits: SearchHit[]
}

function groupHits(hits: SearchHit[]): HitGroup[] {
  const groups: HitGroup[] = []
  const map = new Map<string, HitGroup>()
  for (const hit of hits) {
    let group = map.get(hit.workbookId)
    if (!group) {
      group = {
        workbookId: hit.workbookId,
        workbookName: hit.workbookName,
        relativePath: hit.relativePath,
        hits: []
      }
      map.set(hit.workbookId, group)
      groups.push(group)
    }
    group.hits.push(hit)
  }
  return groups
}

function SearchResults({
  query,
  search,
  snapshot,
  onOpenHit,
  onLoadMore,
  onRetrySearch
}: {
  query: string
  search: SearchViewState
  snapshot: WorkspaceSnapshot
  onOpenHit: (hit: SearchHit) => void
  onLoadMore: () => void
  onRetrySearch: () => void
}): React.JSX.Element {
  const replacing = search.query !== query
  const initialLoading = search.phase === 'loading' && search.hits.length === 0
  const pending = replacing || initialLoading
  const groups = useMemo(() => groupHits(search.hits), [search.hits])
  const building = snapshot.index.state === 'building'
  const progress =
    snapshot.index.total > 0
      ? Math.min(100, Math.round((snapshot.index.completed / snapshot.index.total) * 100))
      : 0

  let heading = 'Searching…'
  if (!pending && (search.phase === 'ready' || search.phase === 'loading')) {
    heading =
      search.total > 0
        ? `${formatNumber(search.total)} ${search.total === 1 ? 'match' : 'matches'}`
        : 'No matches'
  } else if (!pending && search.phase === 'error') {
    heading = 'Search failed'
  }

  return (
    <div className="search-results" aria-label="Search results">
      <div className="search-results-head">
        <span className="results-heading">{heading}</span>
        {search.phase === 'ready' && search.total > 5000 && (
          <span className="results-note">Showing first 5,000</span>
        )}
      </div>
      {building && (
        <div className="indexing-note" aria-live="polite" title="Search prep runs in the background; browsing stays available.">
          <div className="indexing-note-row">
            <span>Preparing search index</span>
            <span>
              {snapshot.index.completed} / {snapshot.index.total}
            </span>
          </div>
          <div className="mini-progress" aria-hidden="true">
            <span style={{ width: `${Math.max(4, progress)}%` }} />
          </div>
        </div>
      )}

      <div className="search-results-scroll">
        {pending && search.hits.length === 0 && (
          <div className="search-skeleton-list" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((item) => (
              <div className="search-skeleton" key={item}>
                <span className="skeleton-line w40" />
                <span className="skeleton-line w90" />
                <span className="skeleton-line w70" />
              </div>
            ))}
          </div>
        )}

        {!pending && search.phase === 'error' && (
          <div className="search-empty" role="alert">
            <span className="empty-icon">
              <TriangleAlert size={22} aria-hidden="true" />
            </span>
            <strong>Search is unavailable</strong>
            <p>{search.error?.message ?? 'Please try again.'}</p>
            <button type="button" className="text-button" onClick={onRetrySearch}>
              Retry
            </button>
          </div>
        )}

        {!pending && search.phase === 'ready' && search.hits.length === 0 && (
          <div className="search-empty">
            <span className="empty-icon">
              <SearchX size={22} aria-hidden="true" />
            </span>
            <strong>No results for “{query}”</strong>
            <p>
              {!search.indexComplete
                ? 'Indexing is still running. More results will appear shortly.'
                : 'Try a shorter keyword. Search matches cell values and formulas across every sheet.'}
            </p>
          </div>
        )}

        {!replacing &&
          groups.map((group) => {
            const directory = group.relativePath.includes('/')
              ? group.relativePath.slice(0, group.relativePath.lastIndexOf('/'))
              : ''
            return (
              <section className="hit-group" key={group.workbookId}>
                <div className="hit-workbook">
                  <FileSpreadsheet size={14} aria-hidden="true" />
                  <span title={group.relativePath}>{group.workbookName}</span>
                </div>
                {directory && <div className="hit-workbook-path">{formatDirectory(directory)}</div>}
                {group.hits.map((hit) => (
                  <button
                    type="button"
                    key={`${hit.workbookId}:${hit.sheetIndex}:${hit.row}:${hit.col}:${hit.field}`}
                    className="search-hit"
                    onClick={() => onOpenHit(hit)}
                    title={`${hit.workbookName} › ${hit.sheetName} › ${hit.address}`}
                  >
                    <span className="hit-location">
                      <span className="hit-sheet">{hit.sheetName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="hit-address">{hit.address}</span>
                      {hit.field === 'formula' && <span className="hit-formula">Formula</span>}
                    </span>
                    <span className="hit-snippet">
                      <span>{normalizeDisplayText(hit.before)}</span>
                      <mark>{normalizeDisplayText(hit.matched)}</mark>
                      <span>{normalizeDisplayText(hit.after)}</span>
                    </span>
                  </button>
                ))}
              </section>
            )
          })}

        {!pending && search.phase === 'ready' && search.nextCursor !== null && (
          <button
            type="button"
            className="load-more"
            onClick={onLoadMore}
            disabled={search.loadingMore}
          >
            {search.loadingMore && <LoaderCircle size={14} className="spin" aria-hidden="true" />}
            {search.loadingMore ? 'Loading…' : 'Show more results'}
          </button>
        )}
        {!pending && search.phase === 'ready' && search.truncated && search.nextCursor === null && (
          <p className="results-limit">
            Too many matches. Only the first 5,000 are shown. Try a more specific keyword.
          </p>
        )}
      </div>
    </div>
  )
}

export function Sidebar({
  snapshot,
  selectedId,
  activeSheetIndex,
  onSelectWorkbook,
  onOpenSheet,
  onChoose,
  onRefresh,
  refreshing,
  searchMode,
  searchQuery,
  search,
  onOpenHit,
  onLoadMore,
  onRetrySearch,
  onShowIssues,
  filter,
  onFilterChange,
  filterInputRef
}: SidebarProps): React.JSX.Element {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  const listRef = useRef<HTMLDivElement>(null)
  const lastScrolledRef = useRef<string | null>(null)
  const indexBuilding = snapshot.index.state === 'building'
  const progress =
    snapshot.index.total > 0
      ? Math.min(100, Math.round((snapshot.index.completed / snapshot.index.total) * 100))
      : 0
  const hasIssues = snapshot.issues.length > 0 || snapshot.stats.failedWorkbooks > 0
  const filterActive = filter.trim().length > 0
  const tree = useMemo(
    () => buildTreeItems(snapshot.workbooks, filter, expanded),
    [snapshot.workbooks, filter, expanded]
  )
  const virtualizer = useVirtualizer({
    count: tree.items.length,
    getScrollElement: () => listRef.current,
    estimateSize: (index) => {
      const item = tree.items[index]
      if (!item) return 40
      if (item.type === 'group') return 36
      if (item.type === 'workbook') return 60
      return 30
    },
    overscan: 10,
    getItemKey: (index) => tree.items[index]?.key ?? index
  })

  // Selecting a workbook (from the tree or a global search hit) reveals its
  // sheets immediately, so switching sheets stays a single click away.
  useEffect(() => {
    if (!selectedId) return
    setExpanded((previous) => {
      if (previous.has(selectedId)) return previous
      const next = new Set(previous)
      next.add(selectedId)
      return next
    })
  }, [selectedId])

  // Keep the active workbook/sheet visible when it is chosen from elsewhere
  // (a global search hit, a restored session, ...).
  useEffect(() => {
    if (!selectedId) return
    const key = `${selectedId}:${activeSheetIndex === null ? 'overview' : activeSheetIndex}`
    if (lastScrolledRef.current === key) return
    let target: number
    if (activeSheetIndex !== null) {
      target = tree.items.findIndex(
        (item) =>
          item.type === 'sheet' &&
          item.workbook.id === selectedId &&
          item.sheet.index === activeSheetIndex
      )
      // Wait for the selected workbook's sheets to expand before deciding
      // where to scroll.
      if (target < 0) return
    } else {
      target = tree.items.findIndex(
        (item) => item.type === 'workbook' && item.workbook.id === selectedId
      )
      if (target < 0) return
    }
    lastScrolledRef.current = key
    virtualizer.scrollToIndex(target, { align: 'auto' })
  }, [tree.items, selectedId, activeSheetIndex, virtualizer, filterActive])

  function toggleWorkbook(id: string): void {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <aside className="sidebar" aria-label="Workspace">
      <div className="workspace-head">
        <div className="workspace-title-row">
          <div className="workspace-ident">
            <span className="workspace-folder-icon" aria-hidden="true">
              <Folder size={16} />
            </span>
            <div className="workspace-name-block">
              <div className="workspace-name" title={snapshot.name}>
                {snapshot.name}
              </div>
              <div className="workspace-path" title={snapshot.root}>
                {snapshot.root}
              </div>
            </div>
          </div>
          <div className="workspace-actions">
            <button
              type="button"
              className="icon-button"
              onClick={onChoose}
              aria-label="Switch folder"
              title="Switch folder"
            >
              <FolderOpen size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onRefresh}
              disabled={refreshing || snapshot.status !== 'ready'}
              aria-label="Refresh folder"
              title="Refresh folder"
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="workspace-meta-row">
          <span>
            {formatNumber(snapshot.stats.totalWorkbooks)}{' '}
            {snapshot.stats.totalWorkbooks === 1 ? 'workbook' : 'workbooks'}
            <span className="dot-sep">·</span>
            {pluralSheets(snapshot.stats.totalSheets)}
          </span>
          {hasIssues && (
            <button type="button" className="issue-link" onClick={onShowIssues}>
              <TriangleAlert size={12} aria-hidden="true" />
              Notices
            </button>
          )}
        </div>

        {indexBuilding && (
          <div
            className="index-progress"
            aria-live="polite"
            title="Search preparation runs in the background; browsing stays available."
          >
            <div className="index-progress-row">
              <span>Preparing search index</span>
              <span>
                {snapshot.index.completed} / {snapshot.index.total}
              </span>
            </div>
            <div className="mini-progress" aria-hidden="true">
              <span style={{ width: `${Math.max(4, progress)}%` }} />
            </div>
          </div>
        )}
        {snapshot.watcher === 'degraded' && (
          <div className="watcher-note">Auto-refresh is unavailable. Use Refresh to update manually.</div>
        )}
      </div>

      {searchMode ? (
        <SearchResults
          query={searchQuery}
          search={search}
          snapshot={snapshot}
          onOpenHit={onOpenHit}
          onLoadMore={onLoadMore}
          onRetrySearch={onRetrySearch}
        />
      ) : (
        <>
          <div className="tree-search-bar">
            <div className="tree-search-box">
              <Search size={14} aria-hidden="true" />
              <input
                ref={filterInputRef}
                value={filter}
                onChange={(event) => onFilterChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  if (filter) onFilterChange('')
                  else event.currentTarget.blur()
                }}
                placeholder="Search workbooks or sheets…"
                aria-label="Search workbooks and sheets"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={200}
              />
              {filter ? (
                <button
                  type="button"
                  className="tree-search-clear"
                  aria-label="Clear sheet search"
                  title="Clear sheet search (Esc)"
                  onClick={() => {
                    onFilterChange('')
                    filterInputRef.current?.focus()
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : (
                <kbd className="tree-search-hint" aria-hidden="true">
                  Ctrl P
                </kbd>
              )}
            </div>
            {filterActive && (
              <div className="tree-search-summary" aria-live="polite">
                {tree.workbookCount} {tree.workbookCount === 1 ? 'workbook' : 'workbooks'} ·{' '}
                {pluralSheets(tree.sheetCount)}
              </div>
            )}
          </div>

          {snapshot.workbooks.length === 0 ? (
            <div className="sidebar-empty">
              <span className="empty-icon">
                <FileSpreadsheet size={22} aria-hidden="true" />
              </span>
              <strong>No Excel files found</strong>
              <p>Every subfolder is included in the scan.</p>
            </div>
          ) : tree.items.length === 0 ? (
            <div className="sidebar-empty tree-empty">
              <span className="empty-icon">
                <SearchX size={22} aria-hidden="true" />
              </span>
              <strong>No workbook or sheet matches</strong>
              <p>Nothing matches “{filter.trim()}”. Try another name or clear the search.</p>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  onFilterChange('')
                  filterInputRef.current?.focus()
                }}
              >
                Clear search
              </button>
            </div>
          ) : (
            <div
              ref={listRef}
              className="file-list-scroll tree-scroll"
              aria-label="Workbooks and sheets"
            >
              <div className="file-list-canvas" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualItem) => {
                  const item = tree.items[virtualItem.index]
                  if (!item) return null
                  if (item.type === 'group') {
                    return (
                      <div
                        key={item.key}
                        className="file-group"
                        data-index={virtualItem.index}
                        style={{ transform: `translateY(${virtualItem.start}px)` }}
                      >
                        <Folder size={12} aria-hidden="true" />
                        <span title={formatDirectory(item.directory)}>
                          {formatDirectory(item.directory)}
                        </span>
                        <span className="file-group-count">{item.count}</span>
                      </div>
                    )
                  }
                  if (item.type === 'sheet') {
                    const active =
                      item.workbook.id === selectedId && item.sheet.index === activeSheetIndex
                    const hidden = item.sheet.visibility !== 'visible'
                    return (
                      <div
                        key={item.key}
                        className="tree-sheet-wrap"
                        data-index={virtualItem.index}
                        style={{ transform: `translateY(${virtualItem.start}px)` }}
                      >
                        <button
                          type="button"
                          className={`tree-sheet-row ${active ? 'is-active' : ''} ${
                            hidden ? 'is-hidden-sheet' : ''
                          }`}
                          onClick={() => onOpenSheet(item.workbook.id, item.sheet.index)}
                          aria-current={active ? 'page' : undefined}
                          title={item.sheet.name}
                        >
                          <span className="tree-sheet-glyph" aria-hidden="true">
                            {hidden ? <EyeOff size={12} /> : <FileSpreadsheet size={12} />}
                          </span>
                          <span className="tree-sheet-name">
                            <HighlightedName text={item.sheet.name} query={filter} />
                          </span>
                        </button>
                      </div>
                    )
                  }

                  const workbook = item.workbook
                  const workbookActive = workbook.id === selectedId
                  const selected = workbookActive && activeSheetIndex === null
                  const meta =
                    workbook.state === 'indexing'
                      ? 'Reading…'
                      : workbook.state === 'error'
                        ? 'Unreadable'
                        : pluralSheets(item.sheets.length)
                  return (
                    <div
                      key={item.key}
                      className="file-row-wrap"
                      data-index={virtualItem.index}
                      style={{ transform: `translateY(${virtualItem.start}px)` }}
                    >
                      <div className="file-row-line">
                        {item.expandable && !filterActive ? (
                          <button
                            type="button"
                            className="tree-toggle"
                            onClick={() => toggleWorkbook(workbook.id)}
                            aria-label={`${item.expanded ? 'Collapse' : 'Expand'} ${workbook.name}`}
                            aria-expanded={item.expanded}
                            title={item.expanded ? 'Collapse sheets' : 'Show sheets'}
                          >
                            <ChevronRight
                              size={14}
                              className={item.expanded ? 'is-open' : undefined}
                              aria-hidden="true"
                            />
                          </button>
                        ) : (
                          <span className="tree-toggle-spacer" aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          className={`file-row ${selected ? 'is-selected' : ''}`}
                          onClick={() => onSelectWorkbook(workbook.id)}
                          aria-current={selected ? 'true' : undefined}
                          aria-label={`${workbook.name}, ${meta}`}
                        >
                          <span className="file-glyph" aria-hidden="true">
                            <FileSpreadsheet size={18} strokeWidth={1.8} />
                          </span>
                          <span className="file-row-text">
                            <span className="file-name" title={workbook.name}>
                              <HighlightedName text={workbook.name} query={filter} />
                            </span>
                            <span
                              className={`file-meta ${
                                workbook.state === 'error' ? 'file-meta-error' : ''
                              }`}
                            >
                              {workbook.state === 'error' && (
                                <TriangleAlert size={12} aria-hidden="true" />
                              )}
                              {meta}
                            </span>
                          </span>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </>
      )}
    </aside>
  )
}
