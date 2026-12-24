// Generates deterministic Excel fixtures for unit, integration and UI tests.
// Run with: node scripts/make-fixtures.mjs
import { createRequire } from 'node:module'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const XLSX = require('xlsx')

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures', 'sample-workspace')

function addSheet(workbook, name, rows, options = {}) {
  const sheet = XLSX.utils.aoa_to_sheet(rows)
  XLSX.utils.book_append_sheet(workbook, sheet, name)
  return sheet
}

// SheetJS recalculates Workbook.Sheets whenever a sheet is appended, so
// visibility must be applied after every sheet exists. Doing it earlier was
// silently dropping the first hidden-sheet flag in .xlsx output.
function applyVisibility(workbook, hiddenByName) {
  workbook.Workbook ??= {}
  workbook.Workbook.Sheets = workbook.SheetNames.map((name, index) => ({
    ...(workbook.Workbook.Sheets?.[index] ?? {}),
    name,
    Hidden: hiddenByName[name] ?? 0
  }))
}

async function main() {
  await rm(root, { recursive: true, force: true })
  await mkdir(join(root, '地区', '华南'), { recursive: true })
  await mkdir(join(root, '旧版本'), { recursive: true })
  await mkdir(join(root, '空目录'), { recursive: true })

  const book = XLSX.utils.book_new()
  addSheet(book, '销售概览', [
    ['产品', '金额', '备注'],
    ['苹果', 120, '华北直营'],
    ['香蕉', 80, '蓝鲸计划'],
    ['合计', 200, '年度销售报表'],
  ])
  book.Sheets['销售概览'].B4 = { t: 'n', v: 200, f: 'SUM(B2:B3)', w: '200' }
  book.Sheets['销售概览']['!merges'] = [{ s: { r: 4, c: 0 }, e: { r: 4, c: 2 } }]
  book.Sheets['销售概览'].A5 = { t: 's', v: '合并的尾注' }
  addSheet(book, '隐藏明细', [
    ['编号', '说明'],
    [1, '隐藏的财务数据'],
    [2, 'hidden keyword'],
    [3, '蓝鲸 plan B'],
  ], { hidden: true })
  addSheet(book, '内部数据', [['仅内部可见', 'VeryHiddenSecret']], { hidden: 2 })
  addSheet(book, '空白', [])
  applyVisibility(book, { 隐藏明细: 1, 内部数据: 2 })
  XLSX.writeFile(book, join(root, '季度经营.xlsx'), { bookType: 'xlsx' })
  XLSX.writeFile(book, join(root, '季度经营.xlsm'), { bookType: 'xlsm' })
  XLSX.writeFile(book, join(root, '季度经营.xlsb'), { bookType: 'xlsb' })
  XLSX.writeFile(book, join(root, '季度经营.xls'), { bookType: 'xls' })

  const region = XLSX.utils.book_new()
  addSheet(region, 'Q1 目标', [
    ['区域', '目标'],
    ['华东', 880],
    ['华南', '蓝鲸计划 第二阶段'],
  ])
  addSheet(region, '备注', [['负责人', '周小舟']])
  XLSX.writeFile(region, join(root, '地区', '华东.xlsx'))

  const south = XLSX.utils.book_new()
  addSheet(south, 'Sheet1', [['索引', '关键词'], [1, 'DeepSeek Search Check'], [2, 'ＦＵＬＬＷＩＤＴＨ']])
  XLSX.writeFile(south, join(root, '地区', '华南', 'South Data.XLSX'))

  const legacy = XLSX.utils.book_new()
  addSheet(legacy, '旧表', [['项目', '结果'], ['历史归档', '遗留关键字']])
  XLSX.writeFile(legacy, join(root, '旧版本', '旧格式.xls'))

  await writeFile(join(root, '损坏的工作簿.xlsx'), 'this is not a real xlsx file')
  await writeFile(join(root, '~$季度经营.xlsx'), 'temporary lock file, ignored')
  await writeFile(join(root, '说明.txt'), 'not an excel file')

  console.log(`Fixtures generated in ${root}`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
