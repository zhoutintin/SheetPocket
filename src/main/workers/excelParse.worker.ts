import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import type { NativeParsedWorkbook, SheetSummary } from '@shared/types'
import type { NativeAddon } from '../native/nativeAddon'
import type { WorkerCall } from '@shared/workerProtocol'
import { replyError, replyOk } from './workerServer'

if (!parentPort) {
  throw new Error('excelParse.worker must run as a worker thread')
}

const native = createRequire(__filename)((workerData as { nativePath: string }).nativePath) as NativeAddon

function normalizeSheet(sheet: SheetSummary): SheetSummary {
  return {
    index: sheet.index,
    name: sheet.name,
    visibility: sheet.visibility,
    kind: sheet.kind,
    rowCount: sheet.rowCount,
    colCount: sheet.colCount,
    firstRow: sheet.firstRow,
    firstCol: sheet.firstCol,
    preview: sheet.preview ?? null
  }
}

function normalizeParsed(raw: NativeParsedWorkbook): NativeParsedWorkbook {
  return {
    sheets: raw.sheets.map(normalizeSheet),
    docs: raw.docs.map((doc) => ({
      sheetIndex: doc.sheetIndex,
      row: doc.row,
      col: doc.col,
      field: doc.field === 'formula' ? 'formula' : 'value',
      text: doc.text
    }))
  }
}

parentPort.on('message', (message: WorkerCall) => {
  try {
    if (message.method === 'nativeVersion') {
      parentPort!.postMessage(replyOk(message.id, native.nativeVersion()))
      return
    }
    if (message.method === 'parseWorkbook') {
      const { path } = message.params as { path: string }
      parentPort!.postMessage(replyOk(message.id, normalizeParsed(native.parseWorkbook(path))))
      return
    }
    throw new Error(`Unknown parse worker method: ${message.method}`)
  } catch (error) {
    parentPort!.postMessage(replyError(message.id, error))
  }
})
