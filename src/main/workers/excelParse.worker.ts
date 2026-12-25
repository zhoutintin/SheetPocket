import { mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { createRequire } from 'node:module'
import { parentPort, threadId, workerData } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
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

function writeShard(shardPath: string, docs: NativeParsedWorkbook['docs']): void {
  mkdirSync(dirname(shardPath), { recursive: true })
  const temporary = `${shardPath}.${process.pid}.${threadId}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, gzipSync(Buffer.from(JSON.stringify(docs), 'utf8')))
    try {
      unlinkSync(shardPath)
    } catch {
      // First write for this workbook.
    }
    renameSync(temporary, shardPath)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      // The temporary file may not have been created.
    }
    throw error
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
      const parsed = native.parseWorkbook(path)
      parentPort!.postMessage(
        replyOk(message.id, {
          sheets: parsed.sheets.map(normalizeSheet),
          docs: parsed.docs
        })
      )
      return
    }
    if (message.method === 'parseWorkbookToCache') {
      const { path, shardPath } = message.params as { path: string; shardPath: string }
      const parsed = native.parseWorkbook(path)
      let cacheWritten = true
      try {
        writeShard(shardPath, parsed.docs)
      } catch (error) {
        cacheWritten = false
        console.warn(
          '[excelParse] cache shard write failed; continuing without disk cache:',
          error instanceof Error ? error.message : String(error)
        )
      }
      parentPort!.postMessage(
        replyOk(message.id, {
          sheets: parsed.sheets.map(normalizeSheet),
          docCount: parsed.docs.length,
          // Cache writing is an optimization. If it fails, keep the parsed
          // docs in memory so the workbook is still browsable and searchable.
          ...(cacheWritten ? {} : { docs: parsed.docs })
        })
      )
      return
    }
    throw new Error(`Unknown parse worker method: ${message.method}`)
  } catch (error) {
    parentPort!.postMessage(replyError(message.id, error))
  }
})
