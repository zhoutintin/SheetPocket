import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { afterAll, describe, expect, it } from 'vitest'
import { WorkspaceCacheStore } from '../src/main/persistence'
import { WorkspaceService } from '../src/main/workspace/WorkspaceService'
import type { WorkspaceSnapshot } from '../src/shared/types'

const root = resolve(import.meta.dirname, '..')
const workspace = process.env.SHEETPOCKET_LARGE_WORKSPACE ?? ''
const enabled = workspace.length > 0 && existsSync(workspace)
const tempRoots: string[] = []

afterAll(async () => {
  for (const directory of tempRoots) {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})

describe.skipIf(!enabled)('large workspace opt-in index budget', () => {
  it(
    'indexes and searches the configured large workspace',
    async () => {
      const userData = await mkdtemp(join(tmpdir(), 'sheetpocket-large-'))
      tempRoots.push(userData)
      const started = performance.now()
      let allParsedMs: number | null = null
      let resolveReady: (() => void) | null = null
      const ready = new Promise<void>((resolvePromise) => {
        resolveReady = resolvePromise
      })
      let emittedReady = false
      const service = new WorkspaceService({
        cache: new WorkspaceCacheStore(userData),
        nativePath: join(root, 'resources', 'native', 'sheetpocket_native.node'),
        parseWorkerPath: join(root, 'out', 'main', 'excel-parse.worker.js'),
        searchWorkerPath: join(root, 'out', 'main', 'search.worker.js'),
        previewWorkerPath: join(root, 'out', 'main', 'excel-preview.worker.js'),
        emitSnapshot: (snapshot: WorkspaceSnapshot) => {
          const elapsed = Math.round(performance.now() - started)
          if (
            allParsedMs === null &&
            snapshot.status === 'ready' &&
            snapshot.stats.totalWorkbooks > 0 &&
            snapshot.stats.readyWorkbooks + snapshot.stats.failedWorkbooks ===
              snapshot.stats.totalWorkbooks
          ) {
            allParsedMs = elapsed
          }
          if (snapshot.status === 'ready' && snapshot.index.state === 'ready' && !emittedReady) {
            emittedReady = true
            resolveReady?.()
          }
        }
      })
      try {
        const opened = await service.openWorkspace(workspace)
        await ready
        const snapshot = service.getSnapshot()
        const searchStarted = performance.now()
        const found = await service.search({ query: 'Monster', limit: 20 })
        console.log(
          JSON.stringify({
            workbooks: opened.stats.totalWorkbooks,
            allParsedMs,
            indexMs: Math.round(performance.now() - started),
            docs: snapshot.index.docs,
            failed: snapshot.stats.failedWorkbooks,
            rssMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
            searchMs: Math.round(performance.now() - searchStarted),
            hits: found.total
          })
        )
        expect(opened.stats.totalWorkbooks).toBe(487)
        expect(snapshot.index.state).toBe('ready')
        expect(snapshot.index.docs).toBe(7_180_666)
        expect(snapshot.stats.failedWorkbooks).toBe(1)
        expect(
          snapshot.workbooks
            .filter((workbook) => workbook.state === 'error')
            .map((workbook) => workbook.name)
        ).toEqual(['_TranslateFile.xls'])
        expect(found.total).toBe(15_296)
      } finally {
        await service.dispose()
      }
    },
    15 * 60_000
  )
})
