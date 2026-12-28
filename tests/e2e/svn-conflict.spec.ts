import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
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
    [...extras, ...dirs.map((d) => join(d, name))].find(
      (candidate): candidate is string => Boolean(candidate && existsSync(candidate))
    ) ?? null
  )
}
const svnExe = findTool('svn.exe', [process.env.SHEETPOCKET_SVN_PATH, 'C:\\Program Files\\TortoiseSVN\\bin\\svn.exe'])
const svnAdminExe = findTool('svnadmin.exe', [svnExe ? join(svnExe, '..', 'svnadmin.exe') : undefined])
async function svn(args: string[]): Promise<void> {
  await run(svnExe!, ['--non-interactive', ...args], { windowsHide: true })
}

test('SVN tree conflict should surface a conflict dialog without crashing', async () => {
  test.skip(!svnExe || !svnAdminExe, 'SVN command-line tools are not installed')
  test.setTimeout(120_000)
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-svn-conflict-')))
  const repo = join(root, 'repo')
  const seed = join(root, 'seed')
  const work = join(root, 'work')
  const userData = join(root, 'userdata')
  await mkdir(userData, { recursive: true })
  await run(svnAdminExe!, ['create', repo], { windowsHide: true })
  const url = pathToFileURL(repo).href
  await svn(['checkout', url, seed])
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['A', 'B'], ['1', '2']]), 'S')
  XLSX.writeFile(workbook, join(seed, 'keep.xlsx'))
  await svn(['add', join(seed, 'keep.xlsx')])
  await svn(['commit', '-m', 'seed', seed])
  await svn(['checkout', url, work])
  await writeFile(join(work, 'build_err.log'), 'local unversioned file\n')
  await writeFile(join(seed, 'build_err.log'), 'remote added file\n')
  await svn(['add', join(seed, 'build_err.log')])
  await svn(['commit', '-m', 'add build_err.log', seed])

  const running = await launchPocket(userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, work)
    await expect(page.locator('.file-row')).toHaveCount(1)
    await waitForIndex(page)
    await page.locator('.update-button').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('Updated with conflicts', { timeout: 30_000 })
    await expect(dialog).toContainText('Conflicted files')
    await expect(dialog).toContainText('build_err.log')
    await expect(page.locator('.file-row')).toHaveCount(1)
    expect(pageErrors).toEqual([])
    await page.getByRole('button', { name: 'Got it' }).click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(() => undefined)
  }
})
