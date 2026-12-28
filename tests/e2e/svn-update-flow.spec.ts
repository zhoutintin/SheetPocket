import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { chooseFolder, launchPocket, waitForIndex } from './helpers'

const run = promisify(execFile)
const XLSX = require('xlsx') as typeof import('xlsx')

function findTool(name: string, extras: Array<string | undefined>): string | null {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(delimiter)
  return (
    [...extras, ...dirs.map((directory) => join(directory, name))].find(
      (candidate): candidate is string => Boolean(candidate && existsSync(candidate))
    ) ?? null
  )
}

const svnExe = findTool('svn.exe', [
  process.env.SHEETPOCKET_SVN_PATH,
  'C:\\Program Files\\TortoiseSVN\\bin\\svn.exe'
])
const svnAdminExe = findTool('svnadmin.exe', [
  svnExe ? join(svnExe, '..', 'svnadmin.exe') : undefined
])

async function svn(args: string[]): Promise<void> {
  await run(svnExe!, ['--non-interactive', ...args], { windowsHide: true })
}

function writeWorkbook(path: string, value: string): void {
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['字段A', '字段B'],
      ['行', value]
    ]),
    '更新表'
  )
  XLSX.writeFile(workbook, path)
}

test('SVN update refreshes sheets and replaces stale search index entries', async () => {
  test.skip(!svnExe || !svnAdminExe, 'SVN command-line tools are not installed')
  test.setTimeout(120_000)
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-svn-')))
  const repo = join(root, 'repo')
  const seed = join(root, 'seed')
  const work = join(root, 'work')
  const userData = join(root, 'userdata')
  await mkdir(userData, { recursive: true })
  await run(svnAdminExe!, ['create', repo], { windowsHide: true })
  const url = pathToFileURL(repo).href
  await svn(['checkout', url, seed])
  writeWorkbook(join(seed, '更新表.xlsx'), '旧关键词')
  await svn(['add', join(seed, '更新表.xlsx')])
  await svn(['commit', '-m', 'seed workbook', seed])
  await svn(['checkout', url, work])

  const running = await launchPocket(userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, work)
    await expect(page.locator('.file-row')).toHaveCount(1)
    await waitForIndex(page)
    await page.locator('.file-row').click()
    await expect(page.locator('.sheet-card')).toHaveCount(1)
    await page.locator('.sheet-card').click()
    await expect(page.locator('.sheet-table')).toContainText('旧关键词')

    writeWorkbook(join(seed, '更新表.xlsx'), 'SVN更新关键词')
    await svn(['commit', '-m', 'update workbook', seed])

    await page.locator('.update-button').click()
    await expect(page.getByRole('dialog')).toContainText('Updating SVN working copy')
    await expect(page.locator('.toast')).toContainText('Updated to the latest version', {
      timeout: 60_000
    })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.sheet-table')).toContainText('SVN更新关键词', {
      timeout: 60_000
    })

    await page.locator('.searchbox input').fill('SVN更新关键词')
    await expect(page.locator('.results-heading')).toContainText('1 match', { timeout: 60_000 })
    await expect(page.locator('.search-hit')).toHaveCount(1)
    await page.locator('.search-hit').click()
    await expect(page.locator('.hit-cell')).toContainText('SVN更新关键词')
    expect(pageErrors).toEqual([])
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})
