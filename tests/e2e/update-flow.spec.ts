import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { chooseFolder, launchPocket, projectRoot, waitForIndex } from './helpers'

const run = promisify(execFile)
const XLSX = require('xlsx') as typeof import('xlsx')
const gitExe = join(projectRoot, 'resources', 'vcs', 'git', 'cmd', 'git.exe')

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await run(
    gitExe,
    ['-c', 'user.name=SheetPocket E2E', '-c', 'user.email=e2e@sheetpocket.local', ...args],
    { cwd, env: { ...process.env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' }, windowsHide: true }
  )
  return result.stdout
}

async function createRepo(): Promise<{ root: string; seed: string; work: string; userData: string }> {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-git-')))
  const seed = join(root, 'seed')
  const bare = join(root, 'remote.git')
  const work = join(root, 'work')
  const userData = join(root, 'userdata')
  await mkdir(seed)
  await mkdir(bare)
  await mkdir(userData)
  await git(seed, ['init', '--initial-branch=main'])
  await git(seed, ['config', 'user.name', 'SheetPocket E2E'])
  await git(seed, ['config', 'user.email', 'e2e@sheetpocket.local'])
  await cp(join(projectRoot, 'tests', 'fixtures', 'sample-workspace', '季度经营.xlsx'), join(seed, '季度经营.xlsx'))
  await git(seed, ['add', '季度经营.xlsx'])
  await git(seed, ['commit', '-m', 'seed workbook'])
  await git(root, ['init', '--bare', '--initial-branch=main', bare])
  await git(seed, ['remote', 'add', 'origin', bare])
  await git(seed, ['push', '-u', 'origin', 'main'])
  await git(root, ['clone', bare, work])
  return { root, seed, work, userData }
}

function writeWorkbook(path: string, heading: string, value: string): void {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([[heading, value]]), '新子表')
  XLSX.writeFile(book, path)
}

test('Git update from the app refreshes the workspace and reports up-to-date', async () => {
  const repo = await createRepo()
  const running = await launchPocket(repo.userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, repo.work)
    await expect(page.locator('.file-row')).toHaveCount(1)
    await waitForIndex(page)
    await expect(page.locator('.update-button')).toHaveText(/Update Git/)

    writeWorkbook(join(repo.seed, '更新后的新表.xlsx'), '新内容', 'Git 更新后的关键词')
    await git(repo.seed, ['add', '更新后的新表.xlsx'])
    await git(repo.seed, ['commit', '-m', 'add updated workbook'])
    await git(repo.seed, ['push'])

    await page.locator('.update-button').click()
    await expect(page.getByRole('dialog')).toContainText('Updating Git repository')
    await expect(page.locator('.toast')).toContainText('Updated to the latest version', { timeout: 30_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.file-row')).toHaveCount(2)
    await expect(page.locator('.file-name')).toContainText(['更新后的新表.xlsx', '季度经营.xlsx'])
    await waitForIndex(page)
    await page.screenshot({ path: join(repo.root, 'after-update.png') })

    await page.locator('.update-button').click()
    await expect(page.locator('.toast')).toContainText('Already up to date', { timeout: 30_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(pageErrors).toEqual([])
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(repo.root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(
      () => undefined
    )
  }
})
