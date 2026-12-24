import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  LoaderCircle,
  LockKeyhole,
  TriangleAlert
} from 'lucide-react'
import type { AppError, SheetCell, SheetSummary, SheetWindow } from '@shared/types'
import { cellAddress, columnLabel } from '@shared/cells'
import { formatNumber, normalizeDisplayText } from '../format'
import type { SearchJump } from '../types'

const ROWS_PER_WINDOW = 200
const COLS_PER_WINDOW = 80

interface SheetViewProps {
  workbookId: string
  workbookMtimeMs: number
  sheetIndex: number
  sheet: SheetSummary
  seedRow: number
  seedCol: number
  jump: SearchJump | null
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function SheetView({
  workbookId,
  workbookMtimeMs,
  sheetIndex,
  sheet,
  seedRow,
  seedCol,
  jump
}: SheetViewProps): React.JSX.Element {
  const emptySheet = sheet.rowCount === 0 || sheet.colCount === 0
  const [startRow, setStartRow] = useState(() =>
    emptySheet ? 1 : clamp(Math.floor(seedRow) || 1, 1, sheet.rowCount)
  )
  const [startCol, setStartCol] = useState(() =>
    emptySheet ? 1 : clamp(Math.floor(seedCol) || 1, 1, sheet.colCount)
  )
  const [data, setData] = useState<SheetWindow | null>(null)
  const [loading, setLoading] = useState(!emptySheet)
  const [error, setError] = useState<AppError | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [highlight, setHighlight] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const handledJumpRef = useRef<number | null>(null)

  useEffect(() => {
    if (emptySheet) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    setData(null)
    void window.sheetpocket.sheet
      .window({
        workbookId,
        sheetIndex,
        startRow,
        startCol,
        rowCount: ROWS_PER_WINDOW,
        colCount: COLS_PER_WINDOW
      })
      .then((result) => {
        if (cancelled) return
        if (result.ok) {
          setData(result.data)
          setLoading(false)
        } else {
          setError(result.error)
          setLoading(false)
        }
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setError({
          code: 'PREVIEW_FAILED',
          message: 'This sheet could not be read. Please try again.',
          detail: reason instanceof Error ? reason.message : String(reason)
        })
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [workbookId, workbookMtimeMs, sheetIndex, sheet.rowCount, sheet.colCount, startRow, startCol, retryTick, emptySheet])

  const endRow = Math.min(sheet.rowCount, startRow + ROWS_PER_WINDOW - 1)
  const endCol = Math.min(sheet.colCount, startCol + COLS_PER_WINDOW - 1)
  const rowNumbers = useMemo(
    () => Array.from({ length: Math.max(0, endRow - startRow + 1) }, (_, index) => startRow + index),
    [startRow, endRow]
  )
  const colNumbers = useMemo(
    () => Array.from({ length: Math.max(0, endCol - startCol + 1) }, (_, index) => startCol + index),
    [startCol, endCol]
  )
  const cellMap = useMemo(() => {
    const map = new Map<string, SheetCell>()
    for (const cell of data?.cells ?? []) map.set(`${cell.row}:${cell.col}`, cell)
    return map
  }, [data])

  useEffect(() => {
    if (!data) return
    if (jump && handledJumpRef.current !== jump.nonce) {
      handledJumpRef.current = jump.nonce
      const address = cellAddress(jump.row, jump.col)
      setHighlight(address)
      const frame = window.requestAnimationFrame(() => {
        const container = scrollRef.current
        if (!container) return
        const target = container.querySelector<HTMLElement>(
          `[data-address="${address}"]`
        )
        target?.scrollIntoView({ block: 'center', inline: 'center' })
      })
      return () => window.cancelAnimationFrame(frame)
    }
    if (!highlight) {
      const frame = window.requestAnimationFrame(() => {
        scrollRef.current?.scrollTo({ top: 0, left: 0 })
      })
      return () => window.cancelAnimationFrame(frame)
    }
    return undefined
  }, [data, jump, highlight])

  function goRow(direction: -1 | 1): void {
    const next =
      direction === 1
        ? Math.min(sheet.rowCount, startRow + ROWS_PER_WINDOW)
        : Math.max(1, startRow - ROWS_PER_WINDOW)
    if (next === startRow) return
    handledJumpRef.current = jump?.nonce ?? null
    setHighlight(null)
    setStartRow(next)
  }

  function goCol(direction: -1 | 1): void {
    const next =
      direction === 1
        ? Math.min(sheet.colCount, startCol + COLS_PER_WINDOW)
        : Math.max(1, startCol - COLS_PER_WINDOW)
    if (next === startCol) return
    handledJumpRef.current = jump?.nonce ?? null
    setHighlight(null)
    setStartCol(next)
  }

  if (emptySheet) {
    return (
      <div className="sheet-view">
        <div className="sheet-empty">
          <span className="empty-icon">
            <FileSpreadsheet size={24} aria-hidden="true" />
          </span>
          <strong>This sheet is empty</strong>
          <p>There are no cells to preview. It still appears in the workbook overview.</p>
        </div>
      </div>
    )
  }

  const canPreviousRow = startRow > 1
  const canNextRow = endRow < sheet.rowCount
  const canPreviousCol = startCol > 1
  const canNextCol = endCol < sheet.colCount
  const showRowPager = sheet.rowCount > ROWS_PER_WINDOW
  const showColPager = sheet.colCount > COLS_PER_WINDOW

  return (
    <div className="sheet-view">
      <div className="sheet-toolbar">
        <div className="sheet-toolbar-meta">
          <span className="preview-pill">
            <LockKeyhole size={12} aria-hidden="true" />
            Read-only preview
          </span>
          <span className="sheet-dimensions">
            {formatNumber(sheet.rowCount)} rows × {formatNumber(sheet.colCount)} columns
          </span>
        </div>
        <div className="pagers" aria-label="Preview paging">
          {showRowPager && (
            <div className="pager">
              <span className="pager-label">
                Rows {formatNumber(startRow)}–{formatNumber(endRow)}
              </span>
              <button
                type="button"
                className="pager-button"
                onClick={() => goRow(-1)}
                disabled={!canPreviousRow}
                aria-label="Previous rows"
                title="Previous rows"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="pager-button"
                onClick={() => goRow(1)}
                disabled={!canNextRow}
                aria-label="Next rows"
                title="Next rows"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
          {showColPager && (
            <div className="pager">
              <span className="pager-label">
                Columns {columnLabel(startCol)}–{columnLabel(endCol)}
              </span>
              <button
                type="button"
                className="pager-button"
                onClick={() => goCol(-1)}
                disabled={!canPreviousCol}
                aria-label="Previous columns"
                title="Previous columns"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="pager-button"
                onClick={() => goCol(1)}
                disabled={!canNextCol}
                aria-label="Next columns"
                title="Next columns"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="grid-frame">
        {loading && (
          <div className="grid-state" role="status" aria-live="polite">
            <LoaderCircle size={20} className="spin" aria-hidden="true" />
            <span>Loading this page…</span>
          </div>
        )}

        {!loading && error && (
          <div className="grid-state grid-state-error" role="alert">
            <span className="empty-icon">
              <TriangleAlert size={22} aria-hidden="true" />
            </span>
            <strong>This page could not be loaded</strong>
            <p>{error.message}</p>
            <button
              type="button"
              className="btn"
              onClick={() => setRetryTick((value) => value + 1)}
            >
              Retry
            </button>
            {error.detail && (
              <details className="tech-details">
                <summary>Technical details</summary>
                <pre>{error.detail}</pre>
              </details>
            )}
          </div>
        )}

        {!loading && !error && data && (
          <div className="grid-scroll" ref={scrollRef} tabIndex={0} aria-label={`${sheet.name} read-only preview`}>
            <table className="sheet-table" aria-label={`${sheet.name} cell preview`}>
              <colgroup>
                <col style={{ width: 56 }} />
                {colNumbers.map((col) => (
                  <col key={col} style={{ width: 148 }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className="grid-corner" aria-hidden="true" />
                  {colNumbers.map((col) => (
                    <th scope="col" className="grid-col-head" key={col} title={`Column ${col}`}>
                      {columnLabel(col)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rowNumbers.map((row) => (
                  <tr key={row}>
                    <th scope="row" className="grid-row-head">
                      {formatNumber(row)}
                    </th>
                    {colNumbers.map((col) => {
                      const address = cellAddress(row, col)
                      const cell = cellMap.get(`${row}:${col}`)
                      const classes = ['grid-cell']
                      if (cell?.valueType === 'number') classes.push('cell-number')
                      if (cell?.valueType === 'boolean') classes.push('cell-boolean')
                      if (cell?.valueType === 'error') classes.push('cell-error')
                      if (cell?.formula) classes.push('cell-formula')
                      if (highlight === address) classes.push('hit-cell')
                      const title = cell
                        ? cell.formula
                          ? `${cell.formula}\nDisplayed value: ${cell.text}`
                          : cell.text
                        : undefined
                      return (
                        <td
                          key={col}
                          data-address={address}
                          className={classes.join(' ')}
                          title={title}
                        >
                          <span className="cell-text">
                            {cell ? normalizeDisplayText(cell.text) : ''}
                          </span>
                          {cell?.formula && (
                            <span className="formula-mark" aria-label="Contains formula">
                              ƒ
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
