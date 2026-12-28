import { createRequire } from 'node:module'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { readSheetComments } from '../src/main/comments/xlsxComments'

const require = createRequire(import.meta.url)
const XLSX = require('xlsx') as typeof import('xlsx')
const tempRoots: string[] = []

afterAll(async () => {
  for (const root of tempRoots) {
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }).catch(
      () => undefined
    )
  }
})

async function commentWorkbook(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sheetpocket-comments-'))
  tempRoots.push(root)
  const file = join(root, '批注表.xlsx')
  const workbook = XLSX.utils.book_new()
  const first = XLSX.utils.aoa_to_sheet([
    ['字段A', '字段B', '字段C'],
    ['a', 'b', 'c']
  ])
  first['A1']!.c = [{ a: '策划', t: '字段A的说明\n第二行' }]
  first['B2']!.c = [{ a: '策划', t: '数据格注释 & <测试>' }]
  XLSX.utils.book_append_sheet(workbook, first, '数据')
  const second = XLSX.utils.aoa_to_sheet([
    ['X', 'Y'],
    ['1', '2']
  ])
  second['B1']!.c = [{ a: '作者', t: '第二张表头注释' }]
  XLSX.utils.book_append_sheet(workbook, second, '其他')
  XLSX.writeFile(workbook, file, { bookType: 'xlsx' })
  return file
}

describe('readSheetComments', () => {
  it('reads header and data comments per worksheet and decodes XML entities', async () => {
    const file = await commentWorkbook()
    const first = readSheetComments(file, 0)
    expect(first.get('1:1')).toBe('字段A的说明\n第二行')
    expect(first.get('2:2')).toBe('数据格注释 & <测试>')
    expect(first.get('1:2')).toBeUndefined()

    const second = readSheetComments(file, 1)
    expect(second.get('1:2')).toBe('第二张表头注释')
    expect(second.get('1:1')).toBeUndefined()
  })

  it('returns an empty map for unsupported formats or out-of-range worksheets', async () => {
    const file = await commentWorkbook()
    expect(readSheetComments(file, 99).size).toBe(0)
    expect(readSheetComments('not-a-workbook.xls', 0).size).toBe(0)
  })

  it('prefers threaded comments over their legacy projection and keeps replies', async () => {
    const file = await commentWorkbook()
    const entries = unzipSync(new Uint8Array(await readFile(file)))
    const relsName = 'xl/worksheets/_rels/sheet1.xml.rels'
    const rels = strFromU8(entries[relsName]!).replace(
      '</Relationships>',
      '<Relationship Id="rIdThreaded" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/></Relationships>'
    )
    entries[relsName] = strToU8(rels)
    entries['xl/threadedComments/threadedComment1.xml'] = strToU8(
      '<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">' +
        '<threadedComment ref="A1" id="{root}"><text>线程表头注释</text></threadedComment>' +
        '<threadedComment ref="A1" parentId="{root}" id="{reply}"><text>回复说明</text></threadedComment>' +
        '</ThreadedComments>'
    )
    await writeFile(file, zipSync(entries))

    const comments = readSheetComments(file, 0)
    expect(comments.get('1:1')).toBe('线程表头注释\n\n回复说明')
  })
})
