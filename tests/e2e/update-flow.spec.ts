import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import { chooseFolder, launchPocket, projectRoot, waitForIndex } from './helpers'

const run = promisify(execFile)
const XLSX = require('xlsx') as typeof import('xlsx')

function findGit(): string {
  const extras = [
    process.env.SHEETPOCKET_GIT_PATH,
    'C:\\Program Files\\Git\\cmd\\git.exe',
    join(projectRoot, 'resources', 'vcs', 'git', 'cmd', 'git.exe')
  ]
  const pathDirs = (process.env.PATH ?? process.env.Path ?? '').split(delimiter)
  const found = [...extras, ...pathDirs.map((directory) => join(directory, 'git.exe'))].find(
    (candidate) => candidate && existsSync(candidate)
  )
  if (!found) throw new Error('Git is required for the update e2e test.')
  return found
}

const gitExe = findGit()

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
    expect(await page.locator('.file-name').allTextContents()).toEqual(
      expect.arrayContaining(['更新后的新表.xlsx', '季度经营.xlsx'])
    )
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

test('Git update from a subdirectory pulls immediately without a scope confirmation', async () => {
  const repo = await createRepo()
  const nested = join(repo.work, 'reports')
  await mkdir(nested)
  await cp(join(repo.work, '季度经营.xlsx'), join(nested, '季度经营.xlsx'))
  const running = await launchPocket(repo.userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, nested)
    await expect(page.locator('.file-row')).toHaveCount(1)
    await waitForIndex(page)
    await expect(page.locator('.update-button')).toHaveText(/Update Git/)

    writeWorkbook(join(repo.seed, '子目录更新.xlsx'), '新内容', '子目录直接更新')
    await git(repo.seed, ['add', '子目录更新.xlsx'])
    await git(repo.seed, ['commit', '-m', 'add workbook from nested update'])
    await git(repo.seed, ['push'])
    await mkdir(join(repo.seed, 'reports'), { recursive: true })
    writeWorkbook(join(repo.seed, 'reports', '子目录新表.xlsx'), '新内容', '子目录直接更新')
    await git(repo.seed, ['add', 'reports/子目录新表.xlsx'])
    await git(repo.seed, ['commit', '-m', 'add nested workbook'])
    await git(repo.seed, ['push'])

    await page.locator('.update-button').click()
    await expect(page.getByRole('dialog')).toContainText('Updating Git repository')
    await expect(page.getByRole('dialog')).not.toContainText('Confirm update scope')
    await expect(page.locator('.toast')).toContainText('Updated to the latest version', { timeout: 30_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.file-row')).toHaveCount(2)
    expect(await page.locator('.file-name').allTextContents()).toEqual(
      expect.arrayContaining(['子目录新表.xlsx', '季度经营.xlsx'])
    )
    expect(pageErrors).toEqual([])
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(repo.root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(
      () => undefined
    )
  }
})
