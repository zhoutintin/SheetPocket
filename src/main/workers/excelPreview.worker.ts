import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import type { NativeAddon, NativeWorkbookPreview } from '../native/nativeAddon'
import type { SheetWindowRequest } from '@shared/types'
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

parentPort.on('message', (message: WorkerCall) => {
  try {
    if (message.method === 'window') {
      const request = message.params as PreviewRequest
      if (cacheKey !== request.cacheKey || preview === null) {
        preview = null
        cacheKey = null
        preview = new native.WorkbookPreview(request.path)
        cacheKey = request.cacheKey
      }
      if (request.sheetIndex < 0 || request.sheetIndex >= preview.sheetCount()) {
        throw new Error('Sheet not found')
      }
      const result = preview.window(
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
