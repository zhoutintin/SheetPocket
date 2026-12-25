import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchPocket } from './helpers'

test('settings gear switches theme and language and remembers the choice', async () => {
  const userData = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-settings-')))
  let running = await launchPocket(userData)
  try {
    let { app, page, pageErrors } = running
    await expect(page.locator('.welcome')).toBeVisible()
    await expect(page.locator('.settings-button')).toBeVisible()
    await expect(page.locator('.update-button')).toHaveCount(0)

    await page.locator('.settings-button').click()
    await expect(page.locator('.settings-panel')).toBeVisible()
    await page.getByRole('button', { name: 'Dark' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await page.getByRole('button', { name: '中文' }).click()
    await expect(page.getByRole('button', { name: '选择文件夹' })).toBeVisible()
    await expect(page.locator('.settings-panel')).toContainText('设置')
    expect(pageErrors).toEqual([])
    await app.close()

    const saved = JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as {
      theme: string
      locale: string
    }
    expect(saved.theme).toBe('dark')
    expect(saved.locale).toBe('zh')

    running = await launchPocket(userData)
    ;({ app, page, pageErrors } = running)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByRole('button', { name: '选择文件夹' })).toBeVisible()
    await page.locator('.settings-button').click()
    await expect(page.locator('.settings-panel')).toContainText('外观')
    expect(pageErrors).toEqual([])
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(userData, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})
