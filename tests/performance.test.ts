import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { performance } from 'node:perf_hooks'
import { afterAll } from 'vitest'
import { WorkspaceCacheStore } from '../src/main/persistence'
import { WorkspaceService } from '../src/main/workspace/WorkspaceService'
import type { WorkspaceSnapshot } from '../src/shared/types'

const require = createRequire(import.meta.url)
const XLSX = require('xlsx') as typeof import('xlsx')
const root = resolve(import.meta.dirname, '..')
const tempRoots: string[] = []

afterAll(async () => {
  for (const directory of tempRoots) {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})

function makeWorkbook(bookIndex: number): Buffer {
  const book = XLSX.utils.book_new()
  const rows = Array.from({ length: 50 }, (_, rowIndex) => [
    `指标${bookIndex}`,
    rowIndex + 1,
    `类别${rowIndex % 10}`,
    `说明 ${bookIndex}-${rowIndex}`,
    `数字 ${rowIndex}`
  ])
  const another = Array.from({ length: 50 }, (_, rowIndex) => [
    `目录${bookIndex}`,
    `字段${rowIndex}`,
    '背景资料',
    `结果 ${bookIndex % 7}`,
    rowIndex
  ])
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['项目', '序号', '类别', '说明', '数字'], ...rows]), '数据')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(another), '补充')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx', compression: true }) as Buffer
}

describe('performance baseline', () => {
  it(
    'indexes 100 workbooks / 50k cells and keeps warm search below 150ms p95',
    async () => {
      const directory = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-perf-')))
      tempRoots.push(directory)
      const workspace = join(directory, 'workspace')
      const userData = join(directory, 'userdata')
      const { mkdir } = await import('node:fs/promises')
      await mkdir(workspace, { recursive: true })
      await mkdir(userData, { recursive: true })
      const generatingStarted = performance.now()
      for (let index = 0; index < 100; index += 1) {
        await writeFile(join(workspace, `批量 ${String(index).padStart(3, '0')}.xlsx`), makeWorkbook(index))
      }
      const generationMs = performance.now() - generatingStarted

      let resolveReady: (() => void) | null = null
      const readyPromise = new Promise<void>((resolvePromise) => {
        resolveReady = resolvePromise
      })
      const service = new WorkspaceService({
        cache: new WorkspaceCacheStore(userData),
        nativePath: join(root, 'resources', 'native', 'sheetpocket_native.node'),
        parseWorkerPath: join(root, 'out', 'main', 'excel-parse.worker.js'),
        searchWorkerPath: join(root, 'out', 'main', 'search.worker.js'),
        previewWorkerPath: join(root, 'out', 'main', 'excel-preview.worker.js'),
        emitSnapshot: (snapshot: WorkspaceSnapshot) => {
          if (snapshot.status === 'ready' && snapshot.index.state === 'ready') resolveReady?.()
        }
      })
      try {
        const indexStarted = performance.now()
        await service.openWorkspace(workspace)
        await Promise.race([
          readyPromise,
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('indexing did not finish within 90s')), 90_000)
          )
        ])
        const indexMs = performance.now() - indexStarted
        const snapshot = service.getSnapshot()
        const totalSheets = snapshot.stats.totalSheets
        const docs = snapshot.index.docs
        expect(snapshot.stats.totalWorkbooks).toBe(100)
        expect(totalSheets).toBe(200)
        expect(docs).toBeGreaterThanOrEqual(50_000)

        // Discard a few unmeasured queries so the native worker and caches are warm.
        await service.search({ query: '指标7', limit: 50 })
        await service.search({ query: '说明 42-10', limit: 50 })

        const durations: number[] = []
        for (let index = 0; index < 28; index += 1) {
          const query = index % 2 === 0 ? `指标${(index * 3) % 100}` : `说明 ${(index * 3) % 100}-${index % 50}`
          const started = performance.now()
          const response = await service.search({ query, limit: 50 })
          durations.push(performance.now() - started)
          expect(response.total).toBeGreaterThan(0)
        }
        durations.sort((a, b) => a - b)
        const p95 = durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))]
        const p50 = durations[Math.floor(durations.length / 2)] ?? 0
        const previewStarted = performance.now()
        const first = snapshot.workbooks[0]!
        const preview = await service.getSheetWindow({
          workbookId: first.id,
          sheetIndex: 0,
          startRow: 1,
          startCol: 1,
          rowCount: 200,
          colCount: 80
        })
        const firstPreviewMs = performance.now() - previewStarted
        console.log(
          JSON.stringify({
            workbooks: snapshot.stats.totalWorkbooks,
            sheets: totalSheets,
            docs,
            generationMs: Math.round(generationMs),
            indexMs: Math.round(indexMs),
            searchP50Ms: Math.round(p50 * 10) / 10,
            searchP95Ms: Math.round((p95 ?? 0) * 10) / 10,
            firstPreviewMs: Math.round(firstPreviewMs),
            previewCells: preview.cells.length
          })
        )
        expect(p95 ?? Infinity).toBeLessThan(150)
        expect(preview.cells.length).toBeGreaterThan(200)
        await service.dispose()

        let resolveCached: (() => void) | null = null
        const cachedReady = new Promise<void>((resolvePromise) => {
          resolveCached = resolvePromise
        })
        const cached = new WorkspaceService({
          cache: new WorkspaceCacheStore(userData),
          nativePath: join(root, 'resources', 'native', 'sheetpocket_native.node'),
          parseWorkerPath: join(root, 'out', 'main', 'excel-parse.worker.js'),
          searchWorkerPath: join(root, 'out', 'main', 'search.worker.js'),
          previewWorkerPath: join(root, 'out', 'main', 'excel-preview.worker.js'),
          emitSnapshot: (next: WorkspaceSnapshot) => {
            if (next.status === 'ready' && next.index.state === 'ready') resolveCached?.()
          }
        })
        try {
          const cachedStarted = performance.now()
          await cached.openWorkspace(workspace)
          await Promise.race([
            cachedReady,
            new Promise((_, reject) =>
              setTimeout(() => reject(new Error('cached indexing did not finish within 90s')), 90_000)
            )
          ])
          const cachedIndexMs = performance.now() - cachedStarted
          console.log(JSON.stringify({ cachedIndexMs: Math.round(cachedIndexMs) }))
          expect(cached.getSnapshot().index.docs).toBeGreaterThanOrEqual(50_000)
        } finally {
          await cached.dispose()
        }
      } finally {
        await service.dispose()
      }
    },
    120_000
  )
})
