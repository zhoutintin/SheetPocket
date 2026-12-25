import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import type { NativeAddon, NativeWorkbookPreview } from '../native/nativeAddon'
import type { SheetCell, SheetFilterResponse, SheetWindowRequest } from '@shared/types'
import type { WorkerCall } from '@shared/workerProtocol'
import { replyError, replyOk } from './workerServer'

if (!parentPort) {
  throw new Error('excelPreview.worker must run as a worker thread')
}

const native = createRequire(__filename)((workerData as { nativePath: string }).nativePath) as NativeAddon
let preview: NativeWorkbookPreview | null = null
let cacheKey: string | null = null

interface PreviewRequest extends SheetWindowRequest {
  path: string
  cacheKey: string
}

interface FilterRequest {
  path: string
  cacheKey: string
  sheetIndex: number
  query: string
  rowCount: number
  colCount: number
  maxRows?: number
  maxCols?: number
}

interface FilterRow {
  row: number
  cells: SheetCell[]
}

type FilterWorkerResult = Omit<SheetFilterResponse, 'rows'> & { rows: FilterRow[] }

function getPreview(path: string, nextCacheKey: string): NativeWorkbookPreview {
  if (cacheKey !== nextCacheKey || preview === null) {
    preview = null
    cacheKey = null
    preview = new native.WorkbookPreview(path)
    cacheKey = nextCacheKey
  }
  return preview
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

function filterSheet(request: FilterRequest): FilterWorkerResult {
  const started = performance.now()
  const workbook = getPreview(request.path, request.cacheKey)
  if (request.sheetIndex < 0 || request.sheetIndex >= workbook.sheetCount()) {
    throw new Error('Sheet not found')
  }
  const query = request.query.trim()
  const totalRows = Math.max(0, Math.floor(Number(request.rowCount) || 0))
  const totalColumns = Math.max(0, Math.floor(Number(request.colCount) || 0))
  const maxRows = Math.max(1, Math.min(1_000, Math.floor(Number(request.maxRows) || 500)))
  const columnCount = Math.min(
    totalColumns,
    Math.max(1, Math.min(200, Math.floor(Number(request.maxCols) || 80)))
  )
  const empty = (): FilterWorkerResult => ({
    query,
    rows: [],
    matchedRows: 0,
    totalRows,
    columnCount,
    totalColumns,
    truncated: false,
    tookMs: Math.round(performance.now() - started)
  })
  if (!query || totalRows <= 1 || totalColumns === 0) return empty()

  const needle = normalizeSearchText(query)
  const rows: FilterRow[] = []
  let matchedRows = 0

  const readChunk = (start: number, count: number): Map<number, SheetCell[]> => {
    const result = workbook.window(request.sheetIndex, start, 1, count, columnCount)
    const byRow = new Map<number, SheetCell[]>()
    for (const cell of result.cells) {
      const existing = byRow.get(cell.row)
      if (existing) existing.push(cell)
      else byRow.set(cell.row, [cell])
    }
    return byRow
  }

  const header = workbook.window(request.sheetIndex, 1, 1, 1, columnCount).cells
  const headerMatches = header.some((cell) =>
    normalizeSearchText(cell.text).includes(needle)
  )

  if (headerMatches) {
    // The original viewer treats row 1 as field names: matching a field
    // name keeps every data row instead of returning a single header hit.
    matchedRows = Math.max(0, totalRows - 1)
    for (let start = 2; start <= totalRows && rows.length < maxRows; start += 1_000) {
      const count = Math.min(1_000, totalRows - start + 1)
      const byRow = readChunk(start, count)
      for (let rowNumber = start; rowNumber < start + count; rowNumber += 1) {
        rows.push({ row: rowNumber, cells: byRow.get(rowNumber) ?? [] })
        if (rows.length >= maxRows) break
      }
    }
  } else {
    for (let start = 2; start <= totalRows; start += 1_000) {
      const count = Math.min(1_000, totalRows - start + 1)
      const byRow = readChunk(start, count)
      for (let rowNumber = start; rowNumber < start + count; rowNumber += 1) {
        const cells = byRow.get(rowNumber) ?? []
        if (!cells.some((cell) => normalizeSearchText(cell.text).includes(needle))) continue
        matchedRows += 1
        if (rows.length < maxRows) rows.push({ row: rowNumber, cells })
      }
    }
  }

  return {
    query,
    rows,
    matchedRows,
    totalRows,
    columnCount,
    totalColumns,
    truncated: matchedRows > rows.length,
    tookMs: Math.round(performance.now() - started)
  }
}

parentPort.on('message', (message: WorkerCall) => {
  try {
    if (message.method === 'window') {
      const request = message.params as PreviewRequest
      const current = getPreview(request.path, request.cacheKey)
      if (request.sheetIndex < 0 || request.sheetIndex >= current.sheetCount()) {
        throw new Error('Sheet not found')
      }
      const result = current.window(
        request.sheetIndex,
        request.startRow,
        request.startCol,
        request.rowCount,
        request.colCount
      )
      parentPort!.postMessage(
        replyOk(message.id, {
          startRow: result.startRow,
          startCol: result.startCol,
          totalRows: result.totalRows,
          totalCols: result.totalCols,
          cells: result.cells.map((cell) => ({
            row: cell.row,
            col: cell.col,
            address: cell.address,
            text: cell.text,
            valueType: cell.valueType,
            formula: cell.formula ?? null
          }))
        })
      )
      return
    }
    if (message.method === 'filter') {
      parentPort!.postMessage(replyOk(message.id, filterSheet(message.params as FilterRequest)))
      return
    }
    if (message.method === 'clear') {
      preview = null
      cacheKey = null
      parentPort!.postMessage(replyOk(message.id, true))
      return
    }
    throw new Error(`Unknown preview worker method: ${message.method}`)
  } catch (error) {
    parentPort!.postMessage(replyError(message.id, error))
  }
})
