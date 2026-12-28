import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  LoaderCircle,
  LockKeyhole,
  MessageSquare,
  Search,
  SearchX,
  TriangleAlert
} from 'lucide-react'
import type {
  AppError,
  SheetCell,
  SheetFilterResponse,
  SheetSummary,
  SheetWindow
} from '@shared/types'
import { cellAddress, columnLabel } from '@shared/cells'
import { formatNumber, normalizeDisplayText } from '../format'
import { useDebouncedValue } from '../hooks'
import { useI18n } from '../i18n'
import type { SearchJump } from '../types'

const ROWS_PER_WINDOW = 200
const COLS_PER_WINDOW = 80
const MAX_FILTER_ROWS = 500
const FILTER_DEBOUNCE_MS = 140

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

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

interface MatchLocation {
  row: number
  col: number
  address: string
}

function CellText({
  text,
  query
}: {
  text: string
  query: string
}): React.JSX.Element {
  const display = normalizeDisplayText(text)
  const needle = query.trim()
  if (!needle) return <>{display}</>
  const index = display.toLowerCase().indexOf(needle.toLowerCase())
  if (index < 0) return <>{display}</>
  return (
    <>
      {display.slice(0, index)}
      <mark className="cell-mark">{display.slice(index, index + needle.length)}</mark>
      {display.slice(index + needle.length)}
    </>
  )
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
  const { t, localize } = useI18n()
  const emptySheet = sheet.rowCount === 0 || sheet.colCount === 0
  const dataRowCount = Math.max(0, sheet.rowCount - 1)

  const [startRow, setStartRow] = useState(() =>
    clamp(Math.floor(seedRow) || 2, 2, Math.max(2, sheet.rowCount))
  )
  const [startCol, setStartCol] = useState(() =>
    emptySheet ? 1 : clamp(Math.floor(seedCol) || 1, 1, sheet.colCount)
  )
  const [data, setData] = useState<SheetWindow | null>(null)
  const [loading, setLoading] = useState(!emptySheet)
  const [error, setError] = useState<AppError | null>(null)
  const [retryTick, setRetryTick] = useState(0)
  const [highlight, setHighlight] = useState<string | null>(null)
  const [header, setHeader] = useState<{
    start: number
    count: number
    cells: Map<number, SheetCell>
  } | null>(null)

  const [searchText, setSearchText] = useState('')
  const trimmedSearch = searchText.trim()
  const debouncedSearch = useDebouncedValue(trimmedSearch, FILTER_DEBOUNCE_MS)
  const filterActive = trimmedSearch.length > 0
  const [filterResult, setFilterResult] = useState<SheetFilterResponse | null>(null)
  const [filterError, setFilterError] = useState<{ query: string; error: AppError } | null>(null)
  const [filterLoading, setFilterLoading] = useState(false)
  const [filterRetryTick, setFilterRetryTick] = useState(0)
  const [activeMatchIndex, setActiveMatchIndex] = useState(0)

  const scrollRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const handledJumpRef = useRef<number | null>(null)

  const currentFilter =
    filterResult && filterResult.query === trimmedSearch && filterResult.query === debouncedSearch
      ? filterResult
      : null
  const currentFilterError =
    filterError && filterError.query === trimmedSearch ? filterError.error : null
  const filterReady = Boolean(filterActive && currentFilter && !filterLoading && !currentFilterError)
  const filterPhase: 'idle' | 'loading' | 'ready' | 'error' = !filterActive
    ? 'idle'
    : currentFilterError
      ? 'error'
      : filterReady
        ? 'ready'
        : 'loading'

  const viewStartCol = filterActive ? 1 : startCol
  const viewColCount = filterActive ? Math.min(sheet.colCount, COLS_PER_WINDOW) : COLS_PER_WINDOW
  const viewEndCol = Math.min(sheet.colCount, viewStartCol + viewColCount - 1)
  const endRow = Math.min(sheet.rowCount, startRow + ROWS_PER_WINDOW - 1)

  const rowNumbers = useMemo(
    () =>
      Array.from(
        { length: Math.max(0, endRow - startRow + 1) },
        (_, index) => startRow + index
      ),
    [startRow, endRow]
  )
  const colNumbers = useMemo(
    () =>
      Array.from(
        { length: Math.max(0, viewEndCol - viewStartCol + 1) },
        (_, index) => viewStartCol + index
      ),
    [viewStartCol, viewEndCol]
  )
  const cellMap = useMemo(() => {
    const map = new Map<string, SheetCell>()
    for (const cell of data?.cells ?? []) map.set(`${cell.row}:${cell.col}`, cell)
    return map
  }, [data])
  const filterRowMaps = useMemo(() => {
    const map = new Map<number, Map<number, SheetCell>>()
    for (const row of currentFilter?.rows ?? []) {
      const byCol = new Map<number, SheetCell>()
      for (const cell of row.cells) byCol.set(cell.col, cell)
      map.set(row.row, byCol)
    }
    return map
  }, [currentFilter])
  const visibleRows = filterActive
    ? filterReady && currentFilter
      ? currentFilter.rows.map((row) => row.row)
      : []
    : rowNumbers
  const headerCells =
    header && header.start === viewStartCol ? header.cells : new Map<number, SheetCell>()

  // Content search over the whole sheet (data rows only; row 1 is the fields).
  useEffect(() => {
    if (!debouncedSearch || emptySheet) {
      setFilterLoading(false)
      setFilterError(null)
      return
    }
    let cancelled = false
    setFilterLoading(true)
    setFilterError(null)
    void window.sheetpocket.sheet
      .filter({
        workbookId,
        sheetIndex,
        query: debouncedSearch,
        maxRows: MAX_FILTER_ROWS,
        maxCols: Math.min(sheet.colCount, COLS_PER_WINDOW)
      })
      .then((result) => {
        if (cancelled) return
        setFilterLoading(false)
        if (result.ok) {
          setFilterResult(result.data)
          setActiveMatchIndex(0)
          return
        }
        if (result.error.code === 'STALE_SNAPSHOT') return
        setFilterResult(null)
        setFilterError({ query: debouncedSearch, error: result.error })
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setFilterLoading(false)
        setFilterResult(null)
        setFilterError({
          query: debouncedSearch,
          error: {
            code: 'SHEET_SEARCH_FAILED',
            message: t('thisSheetCouldNotSearch'),
            detail: reason instanceof Error ? reason.message : String(reason)
          }
        })
      })
    return () => {
      cancelled = true
    }
  }, [
    debouncedSearch,
    workbookId,
    workbookMtimeMs,
    sheetIndex,
    sheet.rowCount,
    sheet.colCount,
    filterRetryTick,
    emptySheet
  ])

  // Normal windowed grid data. While a content search is active the filtered
  // result supplies the rows instead, so no window request is needed.
  useEffect(() => {
    if (emptySheet) {
      setLoading(false)
      return
    }
    if (filterActive) return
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
          message: t('thisSheetCouldNotRead'),
          detail: reason instanceof Error ? reason.message : String(reason)
        })
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    workbookId,
    workbookMtimeMs,
    sheetIndex,
    sheet.rowCount,
    sheet.colCount,
    startRow,
    startCol,
    retryTick,
    emptySheet,
    filterActive
  ])

  // Row 1 holds the field names. It is fetched separately from the data
  // window so the labels stay pinned while paging rows.
  useEffect(() => {
    if (emptySheet) return
    const count = Math.max(1, Math.min(viewColCount, sheet.colCount - viewStartCol + 1))
    let cancelled = false
    void window.sheetpocket.sheet
      .window({
        workbookId,
        sheetIndex,
        startRow: 1,
        startCol: viewStartCol,
        rowCount: 1,
        colCount: count
      })
      .then((result) => {
        if (cancelled || !result.ok) return
        const cells = new Map<number, SheetCell>()
        for (const cell of result.data.cells) cells.set(cell.col, cell)
        setHeader({ start: viewStartCol, count, cells })
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [
    workbookId,
    workbookMtimeMs,
    sheetIndex,
    sheet.colCount,
    sheet.rowCount,
    viewStartCol,
    viewColCount,
    retryTick,
    filterRetryTick,
    emptySheet
  ])

  // A global-search jump highlights its target cell once the window is ready.
  useEffect(() => {
    if (!jump) return
    if (handledJumpRef.current === jump.nonce) return
    handledJumpRef.current = jump.nonce
    setHighlight(cellAddress(jump.row, jump.col))
  }, [jump])

  const matches = useMemo<MatchLocation[]>(() => {
    if (!filterReady || !currentFilter) return []
    const needle = normalizeSearchText(currentFilter.query)
    if (!needle) return []
    const found: MatchLocation[] = []
    const currentHeader = header && header.start === viewStartCol ? header.cells : null
    if (currentHeader) {
      for (const cell of currentHeader.values()) {
        if (!normalizeSearchText(cell.text).includes(needle)) continue
        found.push({ row: 1, col: cell.col, address: cellAddress(1, cell.col) })
      }
    }
    const rows = [...currentFilter.rows].sort((a, b) => a.row - b.row)
    for (const row of rows) {
      const cells = [...row.cells].sort((a, b) => a.col - b.col)
      for (const cell of cells) {
        if (!normalizeSearchText(cell.text).includes(needle)) continue
        found.push({
          row: row.row,
          col: cell.col,
          address: cellAddress(row.row, cell.col)
        })
      }
    }
    return found
  }, [filterReady, currentFilter, header, viewStartCol])

  const matchAddresses = useMemo(
    () => new Set(matches.map((match) => match.address)),
    [matches]
  )
  const safeMatchIndex =
    matches.length === 0 ? -1 : Math.min(activeMatchIndex, matches.length - 1)
  const activeMatch = safeMatchIndex >= 0 ? matches[safeMatchIndex] ?? null : null

  // Scroll the active search match into view inside the filtered table.
  useEffect(() => {
    if (!filterActive || !activeMatch) return
    const frame = window.requestAnimationFrame(() => {
      const target = scrollRef.current?.querySelector<HTMLElement>(
        `[data-address="${activeMatch.address}"]`
      )
      target?.scrollIntoView({ block: 'center', inline: 'center' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [filterActive, activeMatch?.address, currentFilter])

  // Normal-mode scrolling: centre a jump target or reset to the top-left on
  // a fresh page.
  useEffect(() => {
    if (filterActive || !data) return
    const frame = window.requestAnimationFrame(() => {
      if (highlight) {
        const target = scrollRef.current?.querySelector<HTMLElement>(
          `[data-address="${highlight}"]`
        )
        target?.scrollIntoView({ block: 'center', inline: 'center' })
        return
      }
      scrollRef.current?.scrollTo({ top: 0, left: 0 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [data, highlight, filterActive, header])

  // Ctrl+F focuses the in-sheet search, the counterpart to Ctrl+K (all files).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      if (event.key.toLowerCase() !== 'f') return
      if (document.querySelector('dialog[open]')) return
      const input = searchInputRef.current
      if (!input) return
      event.preventDefault()
      input.focus()
      input.select()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function clearSearch(): void {
    const match = activeMatch
    setSearchText('')
    setFilterError(null)
    setData(null)
    setLoading(true)
    setError(null)
    if (!match) return
    handledJumpRef.current = jump?.nonce ?? null
    setStartRow(clamp(match.row - 3, 2, Math.max(2, sheet.rowCount)))
    setStartCol(clamp(Math.floor((match.col - 1) / COLS_PER_WINDOW) * COLS_PER_WINDOW + 1, 1, sheet.colCount))
    setHighlight(match.address)
  }

  function stepMatch(direction: -1 | 1): void {
    if (matches.length === 0) return
    setActiveMatchIndex((previous) => {
      const current = Math.min(previous, matches.length - 1)
      return (current + direction + matches.length) % matches.length
    })
  }

  function goRow(direction: -1 | 1): void {
    const next =
      direction === 1
        ? Math.min(sheet.rowCount, startRow + ROWS_PER_WINDOW)
        : Math.max(2, startRow - ROWS_PER_WINDOW)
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
          <strong>{t('emptySheetTitle')}</strong>
          <p>{t('emptySheetLead')}</p>
        </div>
      </div>
    )
  }

  const canPreviousRow = startRow > 2
  const canNextRow = endRow < sheet.rowCount
  const canPreviousCol = startCol > 1
  const canNextCol = viewEndCol < sheet.colCount
  const showRowPager = !filterActive && dataRowCount > ROWS_PER_WINDOW
  const showColPager = !filterActive && sheet.colCount > COLS_PER_WINDOW
  const showTable =
    filterPhase === 'ready' ? visibleRows.length > 0 : !filterActive && !loading && !error && Boolean(data)

  let statusText: string
  if (!filterActive) {
    statusText = t('rowsFields', {
      rows: formatNumber(dataRowCount),
      fields: formatNumber(sheet.colCount)
    })
  } else if (filterPhase === 'loading') {
    statusText = t('searching')
  } else if (filterPhase === 'error') {
    statusText = t('searchFailed')
  } else if (currentFilter) {
    const total = Math.max(0, currentFilter.totalRows - 1)
    const shown = formatNumber(currentFilter.rows.length)
    const matched = formatNumber(currentFilter.matchedRows)
    let rowsPart: string
    if (currentFilter.truncated) {
      rowsPart = t('showingFirstOf', { shown, matched })
    } else if (currentFilter.matchedRows === total) {
      rowsPart = t('showingAllRows', { total: formatNumber(total) })
    } else {
      rowsPart = t('showingMatchedRows', { matched, total: formatNumber(total) })
    }
    statusText = `${rowsPart} · ${t('fieldsCount', { count: formatNumber(currentFilter.columnCount) })}`
    if (currentFilter.totalColumns > currentFilter.columnCount) {
      statusText += ` · ${t('firstColumnsSearched', {
        shown: formatNumber(currentFilter.columnCount),
        total: formatNumber(currentFilter.totalColumns)
      })}`
    }
    if (activeMatch) statusText += ` · ${t('located', { address: activeMatch.address })}`
  } else {
    statusText = ''
  }

  return (
    <div className="sheet-view">
      <div className="sheet-toolbar">
        <div className="sheet-toolbar-meta">
          <span className="preview-pill">
            <LockKeyhole size={12} aria-hidden="true" />
            {t('readOnlyPreview')}
          </span>
          <span className="sheet-dimensions">
            {t('rowsCols', {
              rows: formatNumber(sheet.rowCount),
              cols: formatNumber(sheet.colCount)
            })}
          </span>
        </div>
        <div className="pagers" aria-label={t('previewPaging')}>
          {showRowPager && (
            <div className="pager">
              <span className="pager-label">
                {t('rowsRange', { start: formatNumber(startRow), end: formatNumber(endRow) })}
              </span>
              <button
                type="button"
                className="pager-button"
                onClick={() => goRow(-1)}
                disabled={!canPreviousRow}
                aria-label={t('previousRows')}
                title={t('previousRows')}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="pager-button"
                onClick={() => goRow(1)}
                disabled={!canNextRow}
                aria-label={t('nextRows')}
                title={t('nextRows')}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
          {showColPager && (
            <div className="pager">
              <span className="pager-label">
                {t('columnsRange', { start: columnLabel(startCol), end: columnLabel(viewEndCol) })}
              </span>
              <button
                type="button"
                className="pager-button"
                onClick={() => goCol(-1)}
                disabled={!canPreviousCol}
                aria-label={t('previousColumns')}
                title={t('previousColumns')}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="pager-button"
                onClick={() => goCol(1)}
                disabled={!canNextCol}
                aria-label={t('nextColumns')}
                title={t('nextColumns')}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="sheet-find-bar" role="search" aria-label={t('searchInSheet')}>
        <label className="sheet-find-label" htmlFor="sheet-content-search">
          <Search size={14} aria-hidden="true" />
          {t('findInSheet')}
        </label>
        <div className={`sheet-find-box ${filterActive ? 'has-value' : ''}`}>
          <input
            ref={searchInputRef}
            id="sheet-content-search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                if (searchText) clearSearch()
                else event.currentTarget.blur()
                return
              }
              if (event.key === 'Enter') {
                if (!filterActive || matches.length === 0) return
                event.preventDefault()
                stepMatch(event.shiftKey ? -1 : 1)
              }
            }}
            placeholder={t('searchCells')}
            aria-label={t('searchCellsAria')}
            title={t('searchCellsTitle')}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={512}
          />
          {filterLoading && filterActive && (
            <LoaderCircle size={14} className="spin sheet-find-spinner" aria-hidden="true" />
          )}
        </div>
        <button
          type="button"
          className="sheet-find-clear"
          onClick={clearSearch}
          disabled={!searchText}
          title={t('clearContentSearch')}
        >
          {t('clear')}
        </button>
        <span className="sheet-find-status" role="status" aria-live="polite">
          {statusText}
        </span>
        {filterReady && matches.length > 1 && (
          <div className="match-nav" aria-label={t('matchesInSheet')}>
            <button
              type="button"
              className="match-button"
              onClick={() => stepMatch(-1)}
              disabled={matches.length < 2}
              aria-label={t('previousMatch')}
              title={t('previousMatchTitle')}
            >
              <ChevronUp size={14} aria-hidden="true" />
            </button>
            <span className="match-count" aria-label={t('matchOf', { current: safeMatchIndex + 1, total: matches.length })}>
              {safeMatchIndex + 1} / {formatNumber(matches.length)}
            </span>
            <button
              type="button"
              className="match-button"
              onClick={() => stepMatch(1)}
              disabled={matches.length < 2}
              aria-label={t('nextMatch')}
              title={t('nextMatchTitle')}
            >
              <ChevronDown size={14} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="grid-frame">
        {!filterActive && loading && (
          <div className="grid-state" role="status" aria-live="polite">
            <LoaderCircle size={20} className="spin" aria-hidden="true" />
            <span>{t('loadingPage')}</span>
          </div>
        )}

        {filterActive && filterPhase === 'loading' && (
          <div className="grid-state" role="status" aria-live="polite">
            <LoaderCircle size={20} className="spin" aria-hidden="true" />
            <span>{t('searchingSheet')}</span>
          </div>
        )}

        {!filterActive && !loading && error && (
          <div className="grid-state grid-state-error" role="alert">
            <span className="empty-icon">
              <TriangleAlert size={22} aria-hidden="true" />
            </span>
            <strong>{t('pageLoadFailed')}</strong>
            <p>{localize(error.message)}</p>
            <button
              type="button"
              className="btn"
              onClick={() => setRetryTick((value) => value + 1)}
            >
              {t('retry')}
            </button>
            {error.detail && (
              <details className="tech-details">
                <summary>{t('technicalDetails')}</summary>
                <pre>{error.detail}</pre>
              </details>
            )}
          </div>
        )}

        {filterActive && filterPhase === 'error' && currentFilterError && (
          <div className="grid-state grid-state-error" role="alert">
            <span className="empty-icon">
              <TriangleAlert size={22} aria-hidden="true" />
            </span>
            <strong>{t('sheetSearchFailed')}</strong>
            <p>{localize(currentFilterError.message)}</p>
            <button
              type="button"
              className="btn"
              onClick={() => setFilterRetryTick((value) => value + 1)}
            >
              {t('retry')}
            </button>
            {currentFilterError.detail && (
              <details className="tech-details">
                <summary>{t('technicalDetails')}</summary>
                <pre>{currentFilterError.detail}</pre>
              </details>
            )}
          </div>
        )}

        {filterActive && filterReady && currentFilter && currentFilter.rows.length === 0 && (
          <div className="grid-state grid-state-no-match">
            <span className="empty-icon">
              <SearchX size={22} aria-hidden="true" />
            </span>
            <strong>{t('noCellsMatch', { query: trimmedSearch })}</strong>
            <p>{t('tryShorterStay')}</p>
            <button type="button" className="btn" onClick={clearSearch}>
              {t('clearSearch')}
            </button>
          </div>
        )}

        {showTable && (
          <div
            ref={scrollRef}
            className="grid-scroll"
            tabIndex={0}
            aria-label={t('sheetPreview', { name: sheet.name })}
          >
            <table className="sheet-table" aria-label={t('cellPreview', { name: sheet.name })}>
              <colgroup>
                <col style={{ width: 56 }} />
                {colNumbers.map((col) => (
                  <col key={col} style={{ width: 148 }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th className="grid-corner" aria-hidden="true" />
                  {colNumbers.map((col) => {
                    const cell = headerCells.get(col)
                    const hasFieldName = Boolean(cell && cell.text.trim())
                    const label = hasFieldName ? cell!.text.trim() : columnLabel(col)
                    const comment = cell?.comment?.trim() ?? ''
                    const address = cellAddress(1, col)
                    const classes = ['grid-col-head']
                    if (hasFieldName) classes.push('has-field-name')
                    if (comment) classes.push('has-comment')
                    if (filterActive && matchAddresses.has(address)) classes.push('match-cell')
                    if (
                      (filterActive && activeMatch?.address === address) ||
                      (!filterActive && highlight === address)
                    ) {
                      classes.push('hit-cell')
                    }
                    const baseTitle = hasFieldName
                      ? `${cell!.text}\n(${t('columnNamed', { name: columnLabel(col) })})`
                      : t('columnNamed', { name: columnLabel(col) })
                    return (
                      <th
                        scope="col"
                        className={classes.join(' ')}
                        key={col}
                        data-address={address}
                        title={comment ? `${baseTitle}\n\n${comment}` : baseTitle}
                      >
                        <span className="grid-col-name">
                          {filterActive ? (
                            <CellText text={label} query={trimmedSearch} />
                          ) : (
                            label
                          )}
                        </span>
                        {hasFieldName && (
                          <span className="grid-col-letter" aria-hidden="true">
                            {columnLabel(col)}
                          </span>
                        )}
                        {comment && (
                          <span className="grid-col-comment" aria-hidden="true">
                            <MessageSquare size={11} strokeWidth={2} />
                          </span>
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => (
                  <tr key={row} className={filterActive ? 'is-match-row' : undefined}>
                    <th scope="row" className="grid-row-head">
                      {formatNumber(row)}
                    </th>
                    {colNumbers.map((col) => {
                      const address = cellAddress(row, col)
                      const cell = filterActive
                        ? filterRowMaps.get(row)?.get(col)
                        : cellMap.get(`${row}:${col}`)
                      const classes = ['grid-cell']
                      if (cell?.valueType === 'number') classes.push('cell-number')
                      if (cell?.valueType === 'boolean') classes.push('cell-boolean')
                      if (cell?.valueType === 'error') classes.push('cell-error')
                      if (cell?.formula) classes.push('cell-formula')
                      if (filterActive) {
                        if (activeMatch?.address === address) classes.push('hit-cell', 'active-match')
                        else if (matchAddresses.has(address)) classes.push('match-cell')
                      } else if (highlight === address) {
                        classes.push('hit-cell')
                      }
                      let title: string | undefined = cell
                        ? cell.formula
                          ? `${cell.formula}\n${t('displayedValue', { value: cell.text })}`
                          : cell.text
                        : undefined
                      const comment = cell?.comment?.trim()
                      if (comment) title = title ? `${title}\n\n${comment}` : comment
                      return (
                        <td
                          key={col}
                          data-address={address}
                          className={classes.join(' ')}
                          title={title}
                        >
                          <span className="cell-text">
                            {cell ? (
                              <CellText
                                text={cell.text}
                                query={filterActive ? trimmedSearch : ''}
                              />
                            ) : (
                              ''
                            )}
                          </span>
                          {cell?.formula && (
                            <span className="formula-mark" aria-label={t('containsFormula')}>
                              ƒ
                            </span>
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))}
                {!filterActive && rowNumbers.length === 0 && (
                  <tr>
                    <td className="grid-empty-row" colSpan={colNumbers.length + 1}>
                      {t('noDataRows')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
