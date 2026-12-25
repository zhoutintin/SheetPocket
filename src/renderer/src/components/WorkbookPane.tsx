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
import { useI18n } from '../i18n'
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
  const { t } = useI18n()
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
          {t('chart')}
        </span>
      )}
      {sheet.kind === 'unknown' && (
        <span className="sheet-badge sheet-badge-kind">
          <FileQuestion size={11} aria-hidden="true" />
          {t('other')}
        </span>
      )}
    </>
  )
}

function summaryText(sheet: SheetSummary, t: ReturnType<typeof useI18n>['t']): string {
  if (sheet.kind === 'chartsheet') return t('chartSheet')
  if (sheet.kind === 'unknown') return t('unsupportedSheet')
  if (sheet.rowCount === 0 || sheet.colCount === 0) return t('emptySheet')
  return t('rowsCols', {
    rows: formatNumber(sheet.rowCount),
    cols: formatNumber(sheet.colCount)
  })
}

function Overview({
  workbook,
  onOpenSheet
}: {
  workbook: WorkbookSummary
  onOpenSheet: (sheetIndex: number) => void
}): React.JSX.Element {
  const { t } = useI18n()
  return (
    <div className="detail-scroll overview-scroll">
      <div className="overview-heading">
        <div>
          <h2>{t('sheetsTitle')}</h2>
          <p>{t('sheetsLead')}</p>
        </div>
        <span className="overview-count">{formatNumber(workbook.sheets.length)}</span>
      </div>

      {workbook.sheets.length === 0 ? (
        <div className="sheet-empty sheet-empty-inline">
          <span className="empty-icon">
            <FileQuestion size={24} aria-hidden="true" />
          </span>
          <strong>{t('noSheets')}</strong>
          <p>{t('unsupportedStructure')}</p>
        </div>
      ) : (
        <div className="sheet-card-grid">
          {workbook.sheets.map((sheet) => (
            <button
              type="button"
              key={`${workbook.id}:${sheet.index}`}
              className="sheet-card"
              onClick={() => onOpenSheet(sheet.index)}
              aria-label={t('openSheet', { name: sheet.name })}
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
              <span className="sheet-card-meta">{summaryText(sheet, t)}</span>
              <span
                className={`sheet-card-preview ${
                  sheet.preview ? '' : 'sheet-card-preview-empty'
                }`}
              >
                {sheet.preview
                  ? sheet.preview
                  : sheet.kind === 'chartsheet'
                    ? t('chartNoPreview')
                    : t('noPreview')}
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
  const { t } = useI18n()
  return (
    <div className="detail-empty">
      <span className="empty-icon empty-icon-large">
        <FileSpreadsheet size={28} aria-hidden="true" />
      </span>
      <h2>{emptyFolder ? t('noExcelYet') : t('chooseWorkbook')}</h2>
      <p>{emptyFolder ? t('emptyFolderLead') : t('pickWorkbookLead')}</p>
      {emptyFolder && (
        <div className="empty-actions">
          <button type="button" className="btn btn-primary" onClick={onChooseFolder}>
            <FolderOpen size={15} aria-hidden="true" />
            {t('chooseAnother')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : undefined} aria-hidden="true" />
            {t('checkAgain')}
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
  const { t, localize } = useI18n()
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
    t('modified', { date: formatModified(workbook.mtimeMs) })
  ].filter(Boolean)

  if (ready && !showingOverview && activeSheet && view.mode === 'sheet') {
    return (
      <section className="detail-pane" aria-label={t('workbookContents')}>
        <div className="sheet-crumbbar">
          <div className="sheet-crumbs">
            <button
              type="button"
              className="sheet-crumb-workbook"
              onClick={() => onViewChange({ mode: 'overview' })}
              title={t('backToOverview', { path: workbook.relativePath })}
            >
              <LayoutGrid size={13} aria-hidden="true" />
              <span>{workbook.name}</span>
            </button>
            <ChevronRight size={14} className="sheet-crumb-sep" aria-hidden="true" />
            <span className="sheet-crumb-sheet" title={activeSheet.name}>
              {activeSheet.name}
            </span>
            <SheetBadges sheet={activeSheet} />
          </div>
          <button
            type="button"
            className="reveal-button"
            onClick={() => onRevealWorkbook(workbook.id)}
            title={t('showInExplorer')}
          >
            <FolderSearch size={15} aria-hidden="true" />
            {t('showInExplorer')}
          </button>
        </div>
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
      </section>
    )
  }

  return (
    <section className="detail-pane" aria-label={t('workbookContents')}>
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
          title={t('showInExplorer')}
        >
          <FolderSearch size={15} aria-hidden="true" />
          {t('showInExplorer')}
        </button>
      </div>

      {workbook.state === 'indexing' && (
        <div className="detail-state" role="status" aria-live="polite">
          <span className="detail-state-icon">
            <LoaderCircle size={24} className="spin" aria-hidden="true" />
          </span>
          <strong>{t('readingSheets')}</strong>
          <p>{t('localParse')}</p>
        </div>
      )}

      {workbook.state === 'error' && (
        <div className="detail-state detail-state-error" role="alert">
          <span className="empty-icon empty-icon-large">
            <TriangleAlert size={26} aria-hidden="true" />
          </span>
          <strong>{localize(workbook.error?.message) || t('workbookUnreadable')}</strong>
          <p>{t('otherUnaffected')}</p>
          {workbook.error?.detail && (
            <details className="tech-details">
              <summary>{t('technicalDetails')}</summary>
              <pre>{workbook.error.detail}</pre>
            </details>
          )}
        </div>
      )}

      {ready && showingOverview && (
        <Overview workbook={workbook} onOpenSheet={onOpenSheet} />
      )}

    </section>
  )
}
