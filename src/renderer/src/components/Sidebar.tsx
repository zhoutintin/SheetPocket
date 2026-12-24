import { useMemo, useRef } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  FileSpreadsheet,
  Folder,
  FolderOpen,
  LoaderCircle,
  RefreshCw,
  SearchX,
  TriangleAlert
} from 'lucide-react'
import type { SearchHit, WorkbookSummary, WorkspaceSnapshot } from '@shared/types'
import { formatDirectory, formatNumber, normalizeDisplayText } from '../format'
import type { SearchViewState } from '../types'

interface SidebarProps {
  snapshot: WorkspaceSnapshot
  selectedId: string | null
  onSelectWorkbook: (id: string) => void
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
}

type FileRow =
  | { type: 'group'; key: string; directory: string; count: number }
  | { type: 'file'; key: string; workbook: WorkbookSummary }

function buildFileRows(workbooks: WorkbookSummary[]): FileRow[] {
  const counts = new Map<string, number>()
  for (const workbook of workbooks) {
    counts.set(workbook.directory, (counts.get(workbook.directory) ?? 0) + 1)
  }
  const rows: FileRow[] = []
  let previousDirectory: string | null = null
  for (const workbook of workbooks) {
    if (workbook.directory !== previousDirectory) {
      previousDirectory = workbook.directory
      rows.push({
        type: 'group',
        key: `group:${workbook.directory}`,
        directory: workbook.directory,
        count: counts.get(workbook.directory) ?? 0
      })
    }
    rows.push({ type: 'file', key: `file:${workbook.id}`, workbook })
  }
  return rows
}

function FileList({
  workbooks,
  selectedId,
  onSelectWorkbook
}: {
  workbooks: WorkbookSummary[]
  selectedId: string | null
  onSelectWorkbook: (id: string) => void
}): React.JSX.Element {
  const parentRef = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => buildFileRows(workbooks), [workbooks])
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => (rows[index]?.type === 'group' ? 36 : 60),
    overscan: 8,
    getItemKey: (index) => rows[index]?.key ?? index
  })

  return (
    <div ref={parentRef} className="file-list-scroll" aria-label="Excel 工作簿">
      <div className="file-list-canvas" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index]
          if (!row) return null
          if (row.type === 'group') {
            return (
              <div
                key={row.key}
                className="file-group"
                data-index={item.index}
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <Folder size={12} aria-hidden="true" />
                <span title={formatDirectory(row.directory)}>{formatDirectory(row.directory)}</span>
                <span className="file-group-count">{row.count}</span>
              </div>
            )
          }

          const workbook = row.workbook
          const selected = workbook.id === selectedId
          const meta =
            workbook.state === 'indexing'
              ? '正在读取…'
              : workbook.state === 'error'
                ? '无法读取'
                : `${formatNumber(workbook.sheets.length)} 张子表`
          return (
            <div
              key={row.key}
              data-index={item.index}
              className="file-row-wrap"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <button
                type="button"
                className={`file-row ${selected ? 'is-selected' : ''}`}
                onClick={() => onSelectWorkbook(workbook.id)}
                aria-current={selected ? 'true' : undefined}
                aria-label={`${workbook.name}，${meta}`}
              >
                <span className="file-glyph" aria-hidden="true">
                  <FileSpreadsheet size={18} strokeWidth={1.8} />
                </span>
                <span className="file-row-text">
                  <span className="file-name" title={workbook.name}>
                    {workbook.name}
                  </span>
                  <span
                    className={`file-meta ${workbook.state === 'error' ? 'file-meta-error' : ''}`}
                  >
                    {workbook.state === 'error' && (
                      <TriangleAlert size={12} aria-hidden="true" />
                    )}
                    {meta}
                  </span>
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </div>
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

  let heading = '正在搜索…'
  if (!pending && (search.phase === 'ready' || search.phase === 'loading')) {
    heading = search.total > 0 ? `找到 ${formatNumber(search.total)} 处匹配` : '没有找到匹配'
  } else if (!pending && search.phase === 'error') {
    heading = '搜索没有完成'
  }

  return (
    <div className="search-results" aria-label="搜索结果">
      <div className="search-results-head">
        <span className="results-heading">{heading}</span>
        {search.phase === 'ready' && search.total > 5000 && (
          <span className="results-note">显示前 5,000 条</span>
        )}
      </div>
      {building && (
        <div className="indexing-note" aria-live="polite">
          <div className="indexing-note-row">
            <span>正在整理全部子表</span>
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
            <strong>搜索暂时不可用</strong>
            <p>{search.error?.message ?? '请稍后再试。'}</p>
            <button type="button" className="text-button" onClick={onRetrySearch}>
              重试
            </button>
          </div>
        )}

        {!pending && search.phase === 'ready' && search.hits.length === 0 && (
          <div className="search-empty">
            <span className="empty-icon">
              <SearchX size={22} aria-hidden="true" />
            </span>
            <strong>没有找到“{query}”</strong>
            <p>
              {!search.indexComplete
                ? '索引还在建立，稍后会继续补充结果。'
                : '试试更短的关键词。搜索会匹配所有子表里的单元格内容和公式。'}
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
                    {hit.field === 'formula' && <span className="hit-formula">公式</span>}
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
            {search.loadingMore ? '正在加载…' : '显示更多结果'}
          </button>
        )}
        {!pending && search.phase === 'ready' && search.truncated && search.nextCursor === null && (
          <p className="results-limit">
            匹配较多，仅显示前 5,000 条。请用更具体的关键词缩小范围。
          </p>
        )}
      </div>
    </div>
  )
}

export function Sidebar({
  snapshot,
  selectedId,
  onSelectWorkbook,
  onChoose,
  onRefresh,
  refreshing,
  searchMode,
  searchQuery,
  search,
  onOpenHit,
  onLoadMore,
  onRetrySearch,
  onShowIssues
}: SidebarProps): React.JSX.Element {
  const indexBuilding = snapshot.index.state === 'building'
  const progress =
    snapshot.index.total > 0
      ? Math.min(100, Math.round((snapshot.index.completed / snapshot.index.total) * 100))
      : 0
  const hasIssues = snapshot.issues.length > 0 || snapshot.stats.failedWorkbooks > 0

  return (
    <aside className="sidebar" aria-label="工作区">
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
              aria-label="切换文件夹"
              title="切换文件夹"
            >
              <FolderOpen size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button"
              onClick={onRefresh}
              disabled={refreshing || snapshot.status !== 'ready'}
              aria-label="刷新文件夹"
              title="刷新文件夹"
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="workspace-meta-row">
          <span>
            {formatNumber(snapshot.stats.totalWorkbooks)} 个工作簿
            <span className="dot-sep">·</span>
            {formatNumber(snapshot.stats.totalSheets)} 张子表
          </span>
          {hasIssues && (
            <button type="button" className="issue-link" onClick={onShowIssues}>
              <TriangleAlert size={12} aria-hidden="true" />
              有提示
            </button>
          )}
        </div>

        {indexBuilding && (
          <div className="index-progress" aria-live="polite">
            <div className="index-progress-row">
              <span>正在读取子表</span>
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
          <div className="watcher-note">自动刷新不可用，可以点击刷新按钮手动更新。</div>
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
      ) : snapshot.workbooks.length === 0 ? (
        <div className="sidebar-empty">
          <span className="empty-icon">
            <FileSpreadsheet size={22} aria-hidden="true" />
          </span>
          <strong>没有找到 Excel 表格</strong>
          <p>会把所有子目录一起找一遍。</p>
        </div>
      ) : (
        <FileList
          workbooks={snapshot.workbooks}
          selectedId={selectedId}
          onSelectWorkbook={onSelectWorkbook}
        />
      )}
    </aside>
  )
}
