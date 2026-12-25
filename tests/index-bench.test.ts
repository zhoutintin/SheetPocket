import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import { afterAll, describe, expect, it } from 'vitest'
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

function makeBook(index: number): Buffer {
  const book = XLSX.utils.book_new()
  const rows = Array.from({ length: 4000 }, (_, row) => [
    `簿${index}`,
    row,
    `单元格内容 ${index}-${row} 蓝鲸计划扩展文本用于加大索引体积`,
    `公式说明 ${row}`
  ])
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['a', 'b', 'c', 'd'], ...rows]), '数据')
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

async function openOnce(workspace: string, userData: string): Promise<{ ms: number; docs: number }> {
  let done: (() => void) | null = null
  const ready = new Promise<void>((resolvePromise) => {
    done = resolvePromise
  })
  const service = new WorkspaceService({
    cache: new WorkspaceCacheStore(userData),
    nativePath: join(root, 'resources', 'native', 'sheetpocket_native.node'),
    parseWorkerPath: join(root, 'out', 'main', 'excel-parse.worker.js'),
    searchWorkerPath: join(root, 'out', 'main', 'search.worker.js'),
    previewWorkerPath: join(root, 'out', 'main', 'excel-preview.worker.js'),
    emitSnapshot: (snapshot: WorkspaceSnapshot) => {
      if (snapshot.status === 'ready' && snapshot.index.state === 'ready') done?.()
    }
  })
  const started = performance.now()
  await service.openWorkspace(workspace)
  await ready
  const ms = Math.round(performance.now() - started)
  const docs = service.getSnapshot().index.docs
  await service.dispose()
  return { ms, docs }
}

describe('larger workbook index cache', () => {
  it('writes sharded cache and reopens faster than a cold parse', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sheetpocket-index-'))
    tempRoots.push(dir)
    const workspace = join(dir, 'workspace')
    const userData = join(dir, 'userdata')
    await mkdir(workspace, { recursive: true })
    await mkdir(userData, { recursive: true })
    for (let index = 0; index < 12; index += 1) {
      await writeFile(join(workspace, `大表${String(index).padStart(2, '0')}.xlsx`), makeBook(index))
    }

    const first = await openOnce(workspace, userData)
    const shards = await readdir(join(userData, 'workspace-cache', 'docs'))
    const second = await openOnce(workspace, userData)
    console.log(JSON.stringify({ first, second, shardCount: shards.length }))
    expect(shards).toHaveLength(12)
    expect(second.docs).toBe(first.docs)
    expect(second.ms).toBeLessThan(first.ms)
  }, 120_000)
})
