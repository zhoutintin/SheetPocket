import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test'
import { join, resolve } from 'node:path'

const electronPath = require('electron') as string
// Playwright transpiles this file as CommonJS in this project, so use
// __dirname rather than import.meta here.
export const projectRoot = resolve(__dirname, '..', '..')
export const fixtureRoot = join(projectRoot, 'tests', 'fixtures', 'sample-workspace')

export interface RunningApp {
  app: ElectronApplication
  page: Page
  pageErrors: string[]
}

export async function launchPocket(userDataDir: string): Promise<RunningApp> {
  const app = await electron.launch({
    args: ['.'],
    cwd: projectRoot,
    executablePath: electronPath,
    env: { ...process.env, SHEETPOCKET_USER_DATA: userDataDir },
    timeout: 60_000
  })
  const page = await app.firstWindow({ timeout: 60_000 })
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.waitForLoadState('domcontentloaded')
  return { app, page, pageErrors }
}

export async function mockFolderDialog(
  app: ElectronApplication,
  folder: string
): Promise<void> {
  await app.evaluate(
    ({ dialog }, folderPath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folderPath] })
    },
    folder
  )
}

export async function chooseFolder(
  app: ElectronApplication,
  page: Page,
  folder: string
): Promise<void> {
  await mockFolderDialog(app, folder)
  await page.getByRole('button', { name: /Choose folder|Switch folder/ }).first().click()
}

export async function waitForIndex(page: Page): Promise<void> {
  await expect(page.locator('.index-progress')).toHaveCount(0, { timeout: 30_000 })
  await expect(page.locator('.file-meta', { hasText: 'Reading' })).toHaveCount(0, {
    timeout: 30_000
  })
}
