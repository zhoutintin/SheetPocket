import { existsSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { parentPort, workerData } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import type { NativeAddon } from '../native/nativeAddon'
import type { NativeSearchDoc } from '@shared/types'
import type { WorkerCall } from '@shared/workerProtocol'
import { replyError, replyOk } from './workerServer'

if (!parentPort) {
  throw new Error('search.worker must run as a worker thread')
}

const native = createRequire(__filename)((workerData as { nativePath: string }).nativePath) as NativeAddon
let index = new native.SearchIndex()

function isIndexFresh(indexPath: string, shardPath: string): boolean {
  try {
    return statSync(indexPath).mtimeMs >= statSync(shardPath).mtimeMs
  } catch {
    return false
  }
}

function removeIndexFile(indexPath: string): void {
  try {
    unlinkSync(indexPath)
  } catch {
    // The index may not exist yet.
  }
}

parentPort.on('message', (message: WorkerCall) => {
  try {
    if (message.method === 'addWorkbook') {
      const { workbookId, docs, indexPath } = message.params as {
        workbookId: string
        docs: NativeSearchDoc[]
        indexPath?: string
      }
      index.addWorkbook(workbookId, docs)
      if (indexPath) {
        removeIndexFile(indexPath)
        index.saveWorkbook(workbookId, indexPath)
      }
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'addWorkbooks') {
      const { workbooks } = message.params as {
        workbooks: Array<{ workbookId: string; docs: NativeSearchDoc[]; indexPath?: string }>
      }
      for (const workbook of workbooks) {
        index.addWorkbook(workbook.workbookId, workbook.docs)
        if (workbook.indexPath) {
          removeIndexFile(workbook.indexPath)
          index.saveWorkbook(workbook.workbookId, workbook.indexPath)
        }
      }
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'addCachedWorkbooks') {
      const { workbooks } = message.params as {
        workbooks: Array<{ workbookId: string; shardPath: string; indexPath?: string }>
      }
      for (const workbook of workbooks) {
        if (
          workbook.indexPath &&
          existsSync(workbook.indexPath) &&
          isIndexFresh(workbook.indexPath, workbook.shardPath)
        ) {
          try {
            index.loadWorkbook(workbook.workbookId, workbook.indexPath)
            continue
          } catch {
            // Fall through and rebuild from the docs shard.
          }
        }
        if (workbook.indexPath) removeIndexFile(workbook.indexPath)
        const docs = JSON.parse(gunzipSync(readFileSync(workbook.shardPath)).toString('utf8')) as NativeSearchDoc[]
        index.addWorkbook(workbook.workbookId, Array.isArray(docs) ? docs : [])
        if (workbook.indexPath) index.saveWorkbook(workbook.workbookId, workbook.indexPath)
      }
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'removeWorkbook') {
      const { workbookId } = message.params as { workbookId: string }
      index.removeWorkbook(workbookId)
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'clear') {
      index.clear()
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'reset') {
      index = new native.SearchIndex()
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'stats') {
      parentPort!.postMessage(replyOk(message.id, index.stats()))
      return
    }
    if (message.method === 'search') {
      const { query, maxResults } = message.params as { query: string; maxResults?: number }
      const result = index.search(query, maxResults)
      parentPort!.postMessage(
        replyOk(message.id, {
          query: result.query,
          hits: result.hits.map((hit) => ({
            workbookId: hit.workbookId,
            sheetIndex: hit.sheetIndex,
            row: hit.row,
            col: hit.col,
            field: hit.field === 'formula' ? 'formula' : 'value',
            before: hit.before,
            matched: hit.matched,
            after: hit.after
          })),
          total: result.total,
          truncated: result.truncated,
          indexedDocs: result.indexedDocs,
          indexedWorkbooks: result.indexedWorkbooks
        })
      )
      return
    }
    throw new Error(`Unknown search worker method: ${message.method}`)
  } catch (error) {
    parentPort!.postMessage(replyError(message.id, error))
  }
})
