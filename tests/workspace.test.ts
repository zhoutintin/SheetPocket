import { createRequire } from 'node:module'
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { WorkspaceCacheStore } from '../src/main/persistence'
import { WorkspaceService } from '../src/main/workspace/WorkspaceService'
import type { WorkspaceSnapshot } from '../src/shared/types'

const require = createRequire(import.meta.url)
const XLSX = require('xlsx') as typeof import('xlsx')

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

interface Harness {
  service: WorkspaceService
  snapshots: WorkspaceSnapshot[]
  waitFor: (
    predicate: (snapshot: WorkspaceSnapshot) => boolean,
    timeoutMs?: number
  ) => Promise<WorkspaceSnapshot>
  dispose: () => Promise<void>
}

function createHarness(userData: string): Harness {
  const snapshots: WorkspaceSnapshot[] = []
  const waiters = new Set<() => void>()
  const service = new WorkspaceService({
    cache: new WorkspaceCacheStore(userData),
    nativePath,
    parseWorkerPath: join(outMain, 'excel-parse.worker.js'),
    searchWorkerPath: join(outMain, 'search.worker.js'),
    previewWorkerPath: join(outMain, 'excel-preview.worker.js'),
    emitSnapshot: (snapshot) => {
      snapshots.push(snapshot)
      for (const waiter of [...waiters]) waiter()
    }
  })

  const waitFor = (
    predicate: (snapshot: WorkspaceSnapshot) => boolean,
    timeoutMs = 20_000
  ): Promise<WorkspaceSnapshot> => {
    return new Promise((resolvePromise, reject) => {
      let timer: NodeJS.Timeout | null = null
      const check = (): void => {
        const snapshot = service.getSnapshot()
        if (!predicate(snapshot)) return
        cleanup()
        resolvePromise(snapshot)
      }
      const cleanup = (): void => {
        waiters.delete(check)
        if (timer) clearTimeout(timer)
      }
      waiters.add(check)
      timer = setTimeout(() => {
        cleanup()
        reject(new Error('Timed out waiting for workspace snapshot'))
      }, timeoutMs)
      check()
    })
  }

  return {
    service,
    snapshots,
    waitFor,
    dispose: () => service.dispose()
  }
}

async function tempDirectory(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  const canonical = await realpath(directory)
  tempRoots.push(canonical)
  return canonical
}

async function copiedFixture(): Promise<{ workspace: string; userData: string }> {
  const directory = await tempDirectory('sheetpocket-ws-')
  const workspace = join(directory, 'workspace')
  const userData = join(directory, 'userdata')
  await cp(fixtureRoot, workspace, { recursive: true })
  await mkdir(userData, { recursive: true })
  return { workspace, userData }
}

function ready(snapshot: WorkspaceSnapshot): boolean {
  return snapshot.status === 'ready' && snapshot.index.state === 'ready'
}

describe('WorkspaceService', () => {
  it(
    'recursively loads the fixture, exposes every sheet and jumps to search hits',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const harness = createHarness(userData)
      try {
        const opened = await harness.service.openWorkspace(workspace)
        expect(opened.status).toBe('ready')
        expect(opened.stats.totalWorkbooks).toBe(8)
        const snapshot = await harness.waitFor(ready)
        expect(snapshot.stats.totalSheets).toBe(20)
        expect(snapshot.stats.failedWorkbooks).toBe(1)
        expect(snapshot.workbooks.some((workbook) => workbook.name === '~$季度经营.xlsx')).toBe(false)
        expect(snapshot.workbooks.some((workbook) => workbook.name === '说明.txt')).toBe(false)

        const xlsx = snapshot.workbooks.find((workbook) => workbook.name === '季度经营.xlsx')
        expect(xlsx?.state).toBe('ready')
        expect(xlsx?.sheets.map((sheet) => sheet.name)).toEqual([
          '销售概览',
          '隐藏明细',
          '内部数据',
          '空白'
        ])
        expect(xlsx?.sheets.map((sheet) => sheet.visibility)).toEqual([
          'visible',
          'hidden',
          'veryHidden',
          'visible'
        ])
        expect(xlsx?.sheets[3]?.rowCount).toBe(0)

        const broken = snapshot.workbooks.find((workbook) => workbook.name === '损坏的工作簿.xlsx')
        expect(broken?.state).toBe('error')
        expect(broken?.error?.message).toContain('could not be read')

        const found = await harness.service.search({ query: '蓝鲸', limit: 2 })
        expect(found.total).toBe(9)
        expect(found.hits).toHaveLength(2)
        expect(found.nextCursor).toBe(2)
        expect(found.indexComplete).toBe(true)
        expect(found.hits[0]?.matched).toBe('蓝鲸')
        expect(found.hits[0]?.address).toMatch(/^[A-Z]+[0-9]+$/)

        const hidden = await harness.service.search({ query: 'VeryHiddenSecret', limit: 20 })
        expect(hidden.total).toBe(4)
        expect(hidden.hits.every((hit) => hit.sheetName === '内部数据')).toBe(true)

        const formula = await harness.service.search({ query: 'SUM(', limit: 20 })
        expect(formula.total).toBeGreaterThanOrEqual(1)
        expect(formula.hits.every((hit) => hit.field === 'formula')).toBe(true)

        const next = await harness.service.search({ query: '蓝鲸', cursor: 2, limit: 3 })
        expect(next.hits).toHaveLength(3)
        expect(next.nextCursor).toBe(5)
        const all = await harness.service.search({ query: '蓝鲸', limit: 20 })
        expect(next.hits.map((hit) => `${hit.workbookId}:${hit.address}`)).toEqual(
          all.hits.slice(2, 5).map((hit) => `${hit.workbookId}:${hit.address}`)
        )

        const empty = await harness.service.search({ query: '   ' })
        expect(empty.total).toBe(0)
        expect(empty.hits).toHaveLength(0)

        const hit = found.hits[0]!
        const preview = await harness.service.getSheetWindow({
          workbookId: hit.workbookId,
          sheetIndex: hit.sheetIndex,
          startRow: Math.max(1, hit.row - 2),
          startCol: 1,
          rowCount: 20,
          colCount: 20
        })
        expect(preview.cells.some((cell) => cell.row === hit.row && cell.col === hit.col)).toBe(true)
        const targetCell = preview.cells.find(
          (cell) => cell.row === hit.row && cell.col === hit.col
        )
        expect(targetCell?.text).toContain('蓝鲸')

        const summary = snapshot.workbooks.find((workbook) => workbook.id === hit.workbookId)
        expect(summary?.state).toBe('ready')
        const brokenResult = await harness.service
          .getSheetWindow({
            workbookId: broken!.id,
            sheetIndex: 0,
            startRow: 1,
            startCol: 1,
            rowCount: 10,
            colCount: 10
          })
          .catch((error: Error) => error)
        expect(String(brokenResult)).toContain('workbook')
      } finally {
        await harness.dispose()
      }
    },
    45_000
  )

  it(
    'writes a reusable cache and rebuilds a deleted one',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const cacheManifest = join(userData, 'workspace-cache', 'manifest.json.gz')
      const first = createHarness(userData)
      try {
        await first.service.openWorkspace(workspace)
        await first.waitFor(ready)
        await new Promise((resolvePromise) => setTimeout(resolvePromise, 2_100))
        expect(existsSync(cacheManifest)).toBe(true)
      } finally {
        await first.dispose()
      }
      expect(existsSync(cacheManifest)).toBe(true)

      const second = createHarness(userData)
      try {
        await second.service.openWorkspace(workspace)
        const reopened = await second.waitFor(ready)
        expect(reopened.index.state).toBe('ready')
        expect(reopened.index.total).toBe(8)
        expect(reopened.index.completed).toBe(8)
        const found = await second.service.search({ query: 'VeryHiddenSecret' })
        expect(found.total).toBe(4)
      } finally {
        await second.dispose()
      }

      await rm(join(userData, 'workspace-cache'), { recursive: true, force: true })
      await writeFile(join(userData, 'workspace-cache.json.gz'), 'this is not gzip')
      const third = createHarness(userData)
      try {
        await third.service.openWorkspace(workspace)
        const rebuilt = await third.waitFor(ready)
        expect(rebuilt.index.docs).toBeGreaterThan(20)
        expect((await third.service.search({ query: '蓝鲸' })).total).toBe(9)
      } finally {
        await third.dispose()
      }
    },
    60_000
  )

  it(
    'watches for new workbooks and refreshes the index without losing selection data',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        await harness.waitFor(ready)

        const workbook = XLSX.utils.book_new()
        const sheet = XLSX.utils.aoa_to_sheet([
          ['名称', '备注'],
          ['新表', 'Watcher 新关键词']
        ])
        XLSX.utils.book_append_sheet(workbook, sheet, '新增表')
        XLSX.writeFile(workbook, join(workspace, '观察者新增.xlsx'))

        const afterAdd = await harness.waitFor(
          (snapshot) =>
            snapshot.workbooks.some((entry) => entry.name === '观察者新增.xlsx') &&
            ready(snapshot),
          25_000
        )
        expect(afterAdd.stats.totalWorkbooks).toBe(9)
        const added = afterAdd.workbooks.find((entry) => entry.name === '观察者新增.xlsx')
        expect(added?.sheets.map((entry) => entry.name)).toEqual(['新增表'])
        const result = await harness.service.search({ query: 'Watcher 新关键词' })
        expect(result.total).toBe(1)
        expect(result.hits[0]?.workbookName).toBe('观察者新增.xlsx')
      } finally {
        await harness.dispose()
      }
    },
    45_000
  )

  it(
    'reports a missing folder and keeps switching workspaces clean',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const other = await tempDirectory('sheetpocket-other-')
      await mkdir(join(other, '空的子目录'), { recursive: true })
      const second = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(
        second,
        XLSX.utils.aoa_to_sheet([['只有另一边的关键词']]),
        '只有这里'
      )
      XLSX.writeFile(second, join(other, '另一个.xlsx'))

      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        await harness.waitFor(ready)
        await harness.service.openWorkspace(other)
        const switched = await harness.waitFor(ready)
        expect(switched.stats.totalWorkbooks).toBe(1)
        expect((await harness.service.search({ query: '蓝鲸' })).total).toBe(0)
        expect((await harness.service.search({ query: '另一边的关键词' })).total).toBe(1)

        const missing = await harness.service.openWorkspace(join(other, '不存在'))
        expect(missing.status).toBe('error')
        expect(missing.fatalError?.code).toBe('WORKSPACE_NOT_FOUND')
      } finally {
        await harness.dispose()
      }
    },
    40_000
  )

  it(
    'filters rows inside one sheet and treats the first row as field names',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        const snapshot = await harness.waitFor(ready)
        const xlsx = snapshot.workbooks.find((workbook) => workbook.name === '季度经营.xlsx')
        expect(xlsx).toBeTruthy()
        const sales = xlsx!.sheets.findIndex((sheet) => sheet.name === '销售概览')
        expect(sales).toBe(0)

        const found = await harness.service.filterSheet({
          workbookId: xlsx!.id,
          sheetIndex: sales,
          query: '蓝鲸',
          maxRows: 100,
          maxCols: 80
        })
        expect(found.query).toBe('蓝鲸')
        expect(found.totalRows).toBe(4)
        expect(found.columnCount).toBe(3)
        expect(found.totalColumns).toBe(3)
        expect(found.matchedRows).toBe(1)
        expect(found.rows).toHaveLength(1)
        expect(found.rows[0]?.row).toBe(3)
        expect(found.rows[0]?.cells.find((cell) => cell.col === 3)?.text).toBe('蓝鲸计划')
        expect(found.truncated).toBe(false)

        // Matching a field name keeps every data row, like the original viewer.
        const all = await harness.service.filterSheet({
          workbookId: xlsx!.id,
          sheetIndex: sales,
          query: '备注'
        })
        expect(all.matchedRows).toBe(3)
        expect(all.rows.map((row) => row.row)).toEqual([2, 3, 4])

        // The filter stays scoped to the selected workbook and sheet.
        const hidden = xlsx!.sheets.findIndex((sheet) => sheet.name === '隐藏明细')
        const hiddenMatches = await harness.service.filterSheet({
          workbookId: xlsx!.id,
          sheetIndex: hidden,
          query: '蓝鲸'
        })
        expect(hiddenMatches.matchedRows).toBe(1)
        expect(hiddenMatches.rows[0]?.row).toBe(4)

        const none = await harness.service.filterSheet({
          workbookId: xlsx!.id,
          sheetIndex: sales,
          query: '找不到的词'
        })
        expect(none.matchedRows).toBe(0)
        expect(none.rows).toEqual([])

        // maxRows truncates the returned rows but keeps the full match count.
        const capped = await harness.service.filterSheet({
          workbookId: xlsx!.id,
          sheetIndex: sales,
          query: '备注',
          maxRows: 2
        })
        expect(capped.matchedRows).toBe(3)
        expect(capped.rows).toHaveLength(2)
        expect(capped.truncated).toBe(true)

        const missing = await harness.service
          .filterSheet({ workbookId: 'missing', sheetIndex: 0, query: '蓝鲸' })
          .catch((error: Error) => error)
        expect(String(missing)).toContain('no longer in the current folder')
      } finally {
        await harness.dispose()
      }
    },
    45_000
  )

  it(
    'finds rows beyond the first preview chunk and caps the returned rows',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const book = XLSX.utils.book_new()
      const data: Array<[string, string]> = [['名称', '备注']]
      for (let index = 1; index <= 1205; index += 1) {
        data.push([`行${index}`, index === 1200 ? '跨块关键词' : `值${index}`])
      }
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(data), '长表')
      XLSX.writeFile(book, join(workspace, '长表.xlsx'))

      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        const snapshot = await harness.waitFor(ready)
        const wb = snapshot.workbooks.find((workbook) => workbook.name === '长表.xlsx')
        expect(wb?.sheets[0]?.rowCount).toBe(1206)

        const found = await harness.service.filterSheet({
          workbookId: wb!.id,
          sheetIndex: 0,
          query: '跨块关键词'
        })
        expect(found.matchedRows).toBe(1)
        expect(found.rows).toHaveLength(1)
        expect(found.rows[0]?.row).toBe(1201)
        expect(found.totalRows).toBe(1206)
        expect(found.truncated).toBe(false)

        const capped = await harness.service.filterSheet({
          workbookId: wb!.id,
          sheetIndex: 0,
          query: '值',
          maxRows: 500
        })
        expect(capped.matchedRows).toBe(1204)
        expect(capped.rows).toHaveLength(500)
        expect(capped.truncated).toBe(true)
        expect(capped.rows[0]?.row).toBe(2)
        expect(capped.rows.at(-1)?.row).toBe(501)

        // A field-name match keeps every data row, including rows in later chunks.
        const header = await harness.service.filterSheet({
          workbookId: wb!.id,
          sheetIndex: 0,
          query: '名称',
          maxRows: 500
        })
        expect(header.matchedRows).toBe(1205)
        expect(header.rows).toHaveLength(500)
        expect(header.truncated).toBe(true)
      } finally {
        await harness.dispose()
      }
    },
    60_000
  )

  it(
    'returns header and cell comments with preview windows and in-sheet filter rows',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const book = XLSX.utils.book_new()
      const sheet = XLSX.utils.aoa_to_sheet([
        ['字段A', '字段B'],
        ['v1', 'v2']
      ])
      sheet['A1']!.c = [{ a: '策划', t: '表头说明' }]
      sheet['B2']!.c = [{ a: '策划', t: '数据说明' }]
      XLSX.utils.book_append_sheet(book, sheet, '批注表')
      XLSX.writeFile(book, join(workspace, '带批注.xlsx'))

      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        const snapshot = await harness.waitFor(ready)
        const wb = snapshot.workbooks.find((workbook) => workbook.name === '带批注.xlsx')
        expect(wb).toBeTruthy()
        const preview = await harness.service.getSheetWindow({
          workbookId: wb!.id,
          sheetIndex: 0,
          startRow: 1,
          startCol: 1,
          rowCount: 10,
          colCount: 10
        })
        expect(preview.cells.find((cell) => cell.row === 1 && cell.col === 1)?.comment).toBe(
          '表头说明'
        )
        expect(preview.cells.find((cell) => cell.row === 2 && cell.col === 2)?.comment).toBe(
          '数据说明'
        )
        expect(preview.cells.find((cell) => cell.row === 1 && cell.col === 2)?.comment).toBeNull()

        const filtered = await harness.service.filterSheet({
          workbookId: wb!.id,
          sheetIndex: 0,
          query: 'v1'
        })
        expect(filtered.rows[0]?.cells.find((cell) => cell.col === 2)?.comment).toBe('数据说明')
      } finally {
        await harness.dispose()
      }
    },
    45_000
  )

  it(
    'reindexes a changed workbook after refresh instead of using its stale index file',
    async () => {
      const { workspace, userData } = await copiedFixture()
      const harness = createHarness(userData)
      try {
        await harness.service.openWorkspace(workspace)
        await harness.waitFor(ready)
        const before = await harness.service.search({ query: '蓝鲸', limit: 20 })
        expect(before.total).toBe(9)

        const replacement = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(
          replacement,
          XLSX.utils.aoa_to_sheet([
            ['产品', '备注'],
            ['x', '刷新后的关键词']
          ]),
          '销售概览'
        )
        XLSX.writeFile(replacement, join(workspace, '季度经营.xlsx'))

        await harness.service.refresh()
        const snapshot = await harness.waitFor(ready)
        const workbook = snapshot.workbooks.find((entry) => entry.name === '季度经营.xlsx')
        expect(workbook?.sheets.map((sheet) => sheet.name)).toEqual(['销售概览'])

        const fresh = await harness.service.search({ query: '刷新后的关键词', limit: 20 })
        expect(fresh.total).toBe(1)
        const old = await harness.service.search({ query: '蓝鲸', limit: 20 })
        expect(old.hits.some((hit) => hit.workbookId === workbook!.id)).toBe(false)
      } finally {
        await harness.dispose()
      }
    },
    60_000
  )
})
