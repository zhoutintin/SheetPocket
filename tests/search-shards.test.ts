import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RpcWorker } from '../src/main/workers/RpcWorker'
import { SearchShardPool, searchShardFor } from '../src/main/workers/SearchShardPool'
import type { NativeSearchDoc, NativeSearchResponse } from '../src/shared/types'

const root = resolve(import.meta.dirname, '..')
const nativePath = join(root, 'resources', 'native', 'sheetpocket_native.node')
const searchWorkerPath = join(root, 'out', 'main', 'search.worker.js')

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function doc(
  row: number,
  col: number,
  text: string,
  field: 'value' | 'formula' = 'value'
): NativeSearchDoc {
  return { sheetIndex: 0, row, col, field, text }
}

function chooseIds(): string[] {
  const picked = new Map<number, string>()
  for (let index = 0; index < 1000 && picked.size < 3; index += 1) {
    const id = `wb_${index.toString(16).padStart(20, '0')}`
    picked.set(searchShardFor(id, 3), id)
  }
  return [...picked.values()]
}

describe('SearchShardPool', () => {
  it('matches one SearchIndex for ordering, totals, replacement and removal', async () => {
    const [first, second, third] = chooseIds()
    const workbooks = [
      {
        workbookId: first!,
        docs: [
          doc(1, 1, 'common first workbook'),
          doc(2, 1, 'common duplicate phrase'),
          doc(3, 1, 'formula common', 'formula')
        ]
      },
      {
        workbookId: second!,
        docs: [
          doc(1, 1, 'common second workbook'),
          doc(2, 1, 'COMMON uppercase'),
          doc(4, 2, 'other text')
        ]
      },
      {
        workbookId: third!,
        docs: [doc(1, 1, 'common third workbook'), doc(2, 1, 'common again')]
      }
    ]
    const single = new RpcWorker(searchWorkerPath, { nativePath }, 'single index')
    const pool = new SearchShardPool(searchWorkerPath, { nativePath }, 3)
    cleanups.push(() => {
      single.dispose()
      pool.dispose()
    })
    await single.call('addWorkbooks', { workbooks }, 60_000)
    await pool.addWorkbooks(workbooks)

    const query = async (maxResults: number): Promise<[NativeSearchResponse, NativeSearchResponse]> =>
      Promise.all([
        single.call<NativeSearchResponse>('search', { query: 'common', maxResults }, 30_000),
        pool.search('common', maxResults)
      ])

    for (const maxResults of [1, 2, 3, 20]) {
      const [expected, actual] = await query(maxResults)
      expect(actual).toEqual(expected)
    }

    const replacement = {
      workbookId: second!,
      docs: [doc(1, 1, 'common replacement only')]
    }
    await single.call('addWorkbooks', { workbooks: [replacement] }, 60_000)
    await pool.addWorkbooks([replacement])
    let [expected, actual] = await query(50)
    expect(actual).toEqual(expected)

    await single.call('removeWorkbook', { workbookId: first! }, 60_000)
    await pool.removeWorkbook(first!)
    ;[expected, actual] = await query(50)
    expect(actual).toEqual(expected)
  })
})
