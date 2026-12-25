import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { WorkspaceCacheStore } from '../src/main/persistence'
import { WorkspaceService } from '../src/main/workspace/WorkspaceService'
import type { WorkspaceSnapshot } from '../src/shared/types'

const root = resolve(import.meta.dirname, '..')
const outMain = join(root, 'out', 'main')
const nativePath = join(root, 'resources', 'native', 'sheetpocket_native.node')
const fixtureRoot = join(root, 'tests', 'fixtures', 'sample-workspace')
const tempRoots: string[] = []

afterAll(async () => {
  for (const directory of tempRoots) {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})

class BrokenShardCache extends WorkspaceCacheStore {
  constructor(
    userData: string,
    private readonly blockedDirectory: string
  ) {
    super(userData)
  }

  override shardPath(workbookId: string): string {
    return join(this.blockedDirectory, `${workbookId}.json.gz`)
  }
}

describe('cache write failure fallback', () => {
  it('keeps a readable workbook searchable when its cache shard cannot be written', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'sheetpocket-cache-fallback-'))
    tempRoots.push(directory)
    const userData = join(directory, 'userdata')
    await mkdir(userData, { recursive: true })
    const blocked = join(directory, 'blocked-directory')
    await writeFile(blocked, 'not a directory')

    let resolveReady: (() => void) | null = null
    const ready = new Promise<void>((resolvePromise) => {
      resolveReady = resolvePromise
    })
    const service = new WorkspaceService({
      cache: new BrokenShardCache(userData, blocked),
      nativePath,
      parseWorkerPath: join(outMain, 'excel-parse.worker.js'),
      searchWorkerPath: join(outMain, 'search.worker.js'),
      previewWorkerPath: join(outMain, 'excel-preview.worker.js'),
      emitSnapshot: (snapshot: WorkspaceSnapshot) => {
        if (snapshot.status === 'ready' && snapshot.index.state === 'ready') resolveReady?.()
      }
    })
    try {
      await service.openWorkspace(fixtureRoot)
      await ready
      const snapshot = service.getSnapshot()
      expect(snapshot.index.state).toBe('ready')
      expect(snapshot.stats.failedWorkbooks).toBe(1)
      expect((await service.search({ query: '蓝鲸', limit: 2 })).total).toBe(9)
    } finally {
      await service.dispose()
    }
  }, 60_000)
})
