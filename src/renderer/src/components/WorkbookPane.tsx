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
          Chart
        </span>
      )}
      {sheet.kind === 'unknown' && (
        <span className="sheet-badge sheet-badge-kind">
          <FileQuestion size={11} aria-hidden="true" />
          Other
        </span>
      )}
    </>
  )
}

function summaryText(sheet: SheetSummary): string {
  if (sheet.kind === 'chartsheet') return 'Chart sheet'
  if (sheet.kind === 'unknown') return 'Unsupported sheet'
  if (sheet.rowCount === 0 || sheet.colCount === 0) return 'Empty sheet'
  return `${formatNumber(sheet.rowCount)} rows × ${formatNumber(sheet.colCount)} columns`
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
          <h2>Sheets</h2>
          <p>Listed in workbook order. Open one for a read-only preview.</p>
        </div>
        <span className="overview-count">{formatNumber(workbook.sheets.length)}</span>
      </div>

      {workbook.sheets.length === 0 ? (
        <div className="sheet-empty sheet-empty-inline">
          <span className="empty-icon">
            <FileQuestion size={24} aria-hidden="true" />
          </span>
          <strong>This workbook has no sheets to show</strong>
          <p>The file may contain an unsupported structure.</p>
        </div>
      ) : (
        <div className="sheet-card-grid">
          {workbook.sheets.map((sheet) => (
            <button
              type="button"
              key={`${workbook.id}:${sheet.index}`}
              className="sheet-card"
              onClick={() => onOpenSheet(sheet.index)}
              aria-label={`Open sheet ${sheet.name}`}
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
                    ? 'This chart sheet has no cells to preview.'
                    : 'No preview'}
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
      <h2>{emptyFolder ? 'No Excel files here yet' : 'Choose a workbook on the left'}</h2>
      <p>
        {emptyFolder
          ? 'SheetPocket scans this folder and every subfolder. Supports .xlsx, .xlsm, .xlsb, and .xls.'
          : 'Pick a workbook to review every sheet, then open a read-only preview.'}
      </p>
      {emptyFolder && (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onChooseFolder}>
            <FolderOpen size={15} aria-hidden="true" />
            Choose another folder
          </button>
          <button
            type="button"
            className="btn"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            Check again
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
    `Modified ${formatModified(workbook.mtimeMs)}`
  ].filter(Boolean)

  return (
    <section className="detail-pane" aria-label="Workbook contents">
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
          title="Show this workbook in File Explorer"
        >
          <FolderSearch size={15} aria-hidden="true" />
          Show in File Explorer
        </button>
      </div>

      {ready && (
        <div
          className="detail-tabs"
          role="tablist"
          aria-label="Workbook views"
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
            Overview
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
                title={`${sheet.name}${hidden ? ` (${visibilityLabel(sheet.visibility)})` : ''}`}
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
          <strong>Reading sheets…</strong>
          <p>Files stay on this computer. Parsing happens locally.</p>
        </div>
      )}

      {workbook.state === 'error' && (
        <div className="detail-state detail-state-error" role="alert">
          <span className="empty-icon empty-icon-large">
            <TriangleAlert size={26} aria-hidden="true" />
          </span>
          <strong>{workbook.error?.message ?? 'This workbook could not be read'}</strong>
          <p>Other workbooks are unaffected. Try opening and saving it in Excel, or use Show in File Explorer.</p>
          {workbook.error?.detail && (
            <details className="tech-details">
              <summary>Technical details</summary>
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
