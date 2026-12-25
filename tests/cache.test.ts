import { gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { WorkspaceCacheStore } from '../src/main/persistence'
import type { WorkspaceCacheFile } from '../src/shared/types'

const gzipAsync = promisify(gzip)
const tempRoots: string[] = []

afterAll(async () => {
  for (const directory of tempRoots) {
    await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})

function sampleCache(root: string): WorkspaceCacheFile {
  return {
    version: 3,
    parserVersion: 'sheetpocket-native-0.1.0',
    root,
    savedAt: 1,
    entries: [
      {
        fingerprint: '10:1',
        summary: {
          id: 'wb_aaa',
          name: 'a.xlsx',
          relativePath: 'a.xlsx',
          directory: '',
          size: 10,
          mtimeMs: 1,
          state: 'ready',
          sheets: [],
          error: null
        },
        docs: [{ sheetIndex: 0, row: 1, col: 1, field: 'value', text: 'alpha' }]
      },
      {
        fingerprint: '20:2',
        summary: {
          id: 'wb_bbb',
          name: 'b.xlsx',
          relativePath: 'b.xlsx',
          directory: '',
          size: 20,
          mtimeMs: 2,
          state: 'ready',
          sheets: [],
          error: null
        },
        docs: [{ sheetIndex: 0, row: 2, col: 1, field: 'value', text: 'beta' }]
      }
    ]
  }
}

describe('WorkspaceCacheStore shards', () => {
  it('writes per-workbook shards and reloads them', async () => {
    const userData = await mkdtemp(join(tmpdir(), 'sheetpocket-cache-'))
    tempRoots.push(userData)
    const store = new WorkspaceCacheStore(userData)
    await store.write(sampleCache('D:\\sheets'))

    const docs = await readdir(join(userData, 'workspace-cache', 'docs'))
    expect(docs.sort()).toEqual(['wb_aaa.json.gz', 'wb_bbb.json.gz'])

    const loaded = await store.read()
    expect(loaded?.root).toBe('D:\\sheets')
    expect(loaded?.entries).toHaveLength(2)
    expect(loaded?.entries[0]?.docs?.[0]?.text).toBe('alpha')
  })

  it('migrates a legacy monolithic cache into shards', async () => {
    const userData = await mkdtemp(join(tmpdir(), 'sheetpocket-cache-legacy-'))
    tempRoots.push(userData)
    const legacy = { ...sampleCache('D:\\legacy'), version: 2 }
    await writeFile(
      join(userData, 'workspace-cache.json.gz'),
      await gzipAsync(Buffer.from(JSON.stringify(legacy), 'utf8'))
    )

    const store = new WorkspaceCacheStore(userData)
    const loaded = await store.read()
    expect(loaded?.entries).toHaveLength(2)
    expect(loaded?.entries[1]?.docs?.[0]?.text).toBe('beta')

    const docs = await readdir(join(userData, 'workspace-cache', 'docs'))
    expect(docs).toHaveLength(2)
    await expect(readFile(join(userData, 'workspace-cache.json.gz'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  it('skips a corrupt shard and keeps the rest', async () => {
    const userData = await mkdtemp(join(tmpdir(), 'sheetpocket-cache-partial-'))
    tempRoots.push(userData)
    const store = new WorkspaceCacheStore(userData)
    await store.write(sampleCache('D:\\partial'))
    await mkdir(join(userData, 'workspace-cache', 'docs'), { recursive: true })
    await writeFile(join(userData, 'workspace-cache', 'docs', 'wb_bbb.json.gz'), 'broken')

    const loaded = await store.read()
    expect(loaded?.entries.map((entry) => entry.summary.id)).toEqual(['wb_aaa'])
  })
})
