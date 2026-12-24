import {
  ArrowRight,
  ChartColumn,
  ChevronRight,
  EyeOff,
  FileQuestion,
  FileSpreadsheet,
  FolderOpen,
  FolderSearch,
  LayoutGrid,
  LoaderCircle,
  RefreshCw,
  TriangleAlert
} from 'lucide-react'
import type { SheetSummary, WorkbookSummary } from '@shared/types'
import {
  formatBytes,
  formatDirectory,
  formatModified,
  formatNumber,
  visibilityLabel
} from '../format'
import type { PaneView } from '../types'
import { SheetView } from './SheetView'

interface WorkbookPaneProps {
  workbook: WorkbookSummary | null
  emptyFolder: boolean
  view: PaneView
  onViewChange: (view: PaneView) => void
  onOpenSheet: (sheetIndex: number) => void
  onRevealWorkbook: (workbookId: string) => void
  onChooseFolder: () => void
  onRefresh: () => void
  refreshing: boolean
}

function SheetBadges({ sheet }: { sheet: SheetSummary }): React.JSX.Element {
  const hiddenLabel = visibilityLabel(sheet.visibility)
  return (
    <>
      {hiddenLabel && (
        <span className="sheet-badge sheet-badge-hidden">
          <EyeOff size={11} aria-hidden="true" />
          {hiddenLabel}
        </span>
      )}
      {sheet.kind === 'chartsheet' && (
        <span className="sheet-badge sheet-badge-kind">
          <ChartColumn size={11} aria-hidden="true" />
          图表
        </span>
      )}
      {sheet.kind === 'unknown' && (
        <span className="sheet-badge sheet-badge-kind">
          <FileQuestion size={11} aria-hidden="true" />
          其他
        </span>
      )}
    </>
  )
}

function summaryText(sheet: SheetSummary): string {
  if (sheet.kind === 'chartsheet') return '图表工作表'
  if (sheet.kind === 'unknown') return '非普通数据表'
  if (sheet.rowCount === 0 || sheet.colCount === 0) return '空子表'
  return `共 ${formatNumber(sheet.rowCount)} 行 × ${formatNumber(sheet.colCount)} 列`
}

function Overview({
  workbook,
  onOpenSheet
}: {
  workbook: WorkbookSummary
  onOpenSheet: (sheetIndex: number) => void
}): React.JSX.Element {
  return (
    <div className="detail-scroll overview-scroll">
      <div className="overview-heading">
        <div>
          <h2>子表</h2>
          <p>全部按工作簿中的顺序列出，选一张查看只读预览。</p>
        </div>
        <span className="overview-count">{formatNumber(workbook.sheets.length)} 张</span>
      </div>

      {workbook.sheets.length === 0 ? (
        <div className="sheet-empty sheet-empty-inline">
          <span className="empty-icon">
            <FileQuestion size={24} aria-hidden="true" />
          </span>
          <strong>这个工作簿里没有可显示的子表</strong>
          <p>文件可能包含不受支持的结构。</p>
        </div>
      ) : (
        <div className="sheet-card-grid">
          {workbook.sheets.map((sheet) => (
            <button
              type="button"
              key={`${workbook.id}:${sheet.index}`}
              className="sheet-card"
              onClick={() => onOpenSheet(sheet.index)}
              aria-label={`打开子表 ${sheet.name}`}
            >
              <span className="sheet-card-top">
                <span className="sheet-card-number">
                  {String(sheet.index + 1).padStart(2, '0')}
                </span>
                <span className="sheet-card-arrow" aria-hidden="true">
                  <ChevronRight size={16} />
                </span>
              </span>
              <span className="sheet-card-title-row">
                <span className="sheet-card-title" title={sheet.name}>
                  {sheet.name}
                </span>
                <SheetBadges sheet={sheet} />
              </span>
              <span className="sheet-card-meta">{summaryText(sheet)}</span>
              <span
                className={`sheet-card-preview ${
                  sheet.preview ? '' : 'sheet-card-preview-empty'
                }`}
              >
                {sheet.preview
                  ? sheet.preview
                  : sheet.kind === 'chartsheet'
                    ? '这个图表工作表没有可预览的单元格。'
                    : '暂无内容'}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function EmptyDetail({
  emptyFolder,
  onChooseFolder,
  onRefresh,
  refreshing
}: {
  emptyFolder: boolean
  onChooseFolder: () => void
  onRefresh: () => void
  refreshing: boolean
}): React.JSX.Element {
  return (
    <div className="detail-empty">
      <span className="empty-icon empty-icon-large">
        <FileSpreadsheet size={28} aria-hidden="true" />
      </span>
      <h2>{emptyFolder ? '这里还没有 Excel 文件' : '从左侧选择一个工作簿'}</h2>
      <p>
        {emptyFolder
          ? 'SheetPocket 会递归查看这个文件夹和它的所有子目录。支持 .xlsx、.xlsm、.xlsb 和 .xls。'
          : '选择一个工作簿，先看清它的全部子表，再打开只读预览。'}
      </p>
      {emptyFolder && (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onChooseFolder}>
            <FolderOpen size={15} aria-hidden="true" />
            选择其他文件夹
          </button>
          <button
            type="button"
            className="btn"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            重新检查
          </button>
        </div>
      )}
    </div>
  )
}

export function WorkbookPane({
  workbook,
  emptyFolder,
  view,
  onViewChange,
  onOpenSheet,
  onRevealWorkbook,
  onChooseFolder,
  onRefresh,
  refreshing
}: WorkbookPaneProps): React.JSX.Element {
  if (!workbook) {
    return (
      <section className="detail-pane">
        <EmptyDetail
          emptyFolder={emptyFolder}
          onChooseFolder={onChooseFolder}
          onRefresh={onRefresh}
          refreshing={refreshing}
        />
      </section>
    )
  }

  const ready = workbook.state === 'ready'
  const activeSheet =
    ready && view.mode === 'sheet' ? workbook.sheets[view.sheetIndex] : undefined
  const showingOverview = view.mode === 'overview' || !activeSheet
  const sublineParts = [
    formatDirectory(workbook.directory),
    formatBytes(workbook.size),
    `修改于 ${formatModified(workbook.mtimeMs)}`
  ].filter(Boolean)

  return (
    <section className="detail-pane" aria-label="工作簿内容">
      <div className="workbook-head">
        <div className="workbook-ident">
          <div className="workbook-title-line">
            <h1 title={workbook.name}>{workbook.name}</h1>
          </div>
          <div className="workbook-subline" title={workbook.relativePath}>
            {sublineParts.join(' · ')}
          </div>
        </div>
        <button
          type="button"
          className="reveal-button"
          onClick={() => onRevealWorkbook(workbook.id)}
          title="在资源管理器中显示这个工作簿"
        >
          <FolderSearch size={15} aria-hidden="true" />
          在资源管理器中显示
        </button>
      </div>

      {ready && (
        <div
          className="detail-tabs"
          role="tablist"
          aria-label="工作簿视图"
          onWheel={(event) => {
            if (event.deltaY !== 0) event.currentTarget.scrollLeft += event.deltaY
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={showingOverview}
            className={`detail-tab ${showingOverview ? 'is-active' : ''}`}
            onClick={() => onViewChange({ mode: 'overview' })}
          >
            <LayoutGrid size={14} aria-hidden="true" />
            概览
          </button>
          {workbook.sheets.map((sheet) => {
            const active = !showingOverview && activeSheet?.index === sheet.index
            const hidden = sheet.visibility !== 'visible'
            return (
              <button
                type="button"
                role="tab"
                aria-selected={active}
                key={`${workbook.id}:tab:${sheet.index}`}
                className={`detail-tab ${active ? 'is-active' : ''} ${
                  hidden ? 'detail-tab-hidden' : ''
                }`}
                title={`${sheet.name}${hidden ? `（${visibilityLabel(sheet.visibility)}）` : ''}`}
                onClick={() => onOpenSheet(sheet.index)}
              >
                {sheet.visibility !== 'visible' && <EyeOff size={12} aria-hidden="true" />}
                {sheet.kind === 'chartsheet' && (
                  <ChartColumn size={12} aria-hidden="true" />
                )}
                <span>{sheet.name}</span>
              </button>
            )
          })}
        </div>
      )}

      {workbook.state === 'indexing' && (
        <div className="detail-state" role="status" aria-live="polite">
          <span className="detail-state-icon">
            <LoaderCircle size={24} className="spin" aria-hidden="true" />
          </span>
          <strong>正在读取子表…</strong>
          <p>文件内容不会上传，解析在本机完成。</p>
        </div>
      )}

      {workbook.state === 'error' && (
        <div className="detail-state detail-state-error" role="alert">
          <span className="empty-icon empty-icon-large">
            <TriangleAlert size={26} aria-hidden="true" />
          </span>
          <strong>{workbook.error?.message ?? '这个工作簿无法读取'}</strong>
          <p>其他工作簿不受影响。可以尝试用 Excel 打开并重新保存，或点击右上角在资源管理器中显示。</p>
          {workbook.error?.detail && (
            <details className="tech-details">
              <summary>技术详情</summary>
              <pre>{workbook.error.detail}</pre>
            </details>
          )}
        </div>
      )}

      {ready && showingOverview && (
        <Overview workbook={workbook} onOpenSheet={onOpenSheet} />
      )}

      {ready && !showingOverview && activeSheet && view.mode === 'sheet' && (
        <SheetView
          key={`${workbook.id}:${activeSheet.index}:${view.seedNonce}:${workbook.mtimeMs}`}
          workbookId={workbook.id}
          workbookMtimeMs={workbook.mtimeMs}
          sheetIndex={activeSheet.index}
          sheet={activeSheet}
          seedRow={view.seedRow}
          seedCol={view.seedCol}
          jump={view.jump}
        />
      )}
    </section>
  )
}
