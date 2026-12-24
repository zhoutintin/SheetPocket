import { expect, test } from '@playwright/test'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseFolder, fixtureRoot, launchPocket, waitForIndex } from './helpers'

test('welcome → recursive workspace → overview → search jump → restore', async () => {
  const userData = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-app-')))
  let running = await launchPocket(userData)
  try {
    let { app, page, pageErrors } = running
    await expect(page.locator('.welcome')).toBeVisible()
    await expect(page.getByRole('button', { name: /选择表格文件夹/ })).toBeVisible()
    await page.screenshot({ path: join(userData, 'welcome.png') })

    await chooseFolder(app, page, fixtureRoot)
    await expect(page.locator('.file-row')).toHaveCount(8)
    await waitForIndex(page)
    await expect(page.locator('.workspace-meta-row')).toContainText('8 个工作簿')
    await expect(page.locator('.workspace-meta-row')).toContainText('20 张子表')
    await expect(page.locator('.file-meta-error')).toContainText('无法读取')

    await page.locator('.file-row').filter({ hasText: '季度经营.xlsx' }).click()
    await expect(page.locator('.sheet-card')).toHaveCount(4)
    await expect(page.locator('.sheet-card-title')).toHaveText([
      '销售概览',
      '隐藏明细',
      '内部数据',
      '空白'
    ])
    await expect(page.locator('.sheet-badge-hidden')).toContainText(['隐藏', '深度隐藏'])
    await page.screenshot({ path: join(userData, 'overview.png') })

    await page.locator('.searchbox input').fill('蓝鲸')
    await expect(page.locator('.results-heading')).toContainText('9 处匹配')
    await expect(page.locator('.search-hit').first()).toBeVisible()
    await page.locator('.search-hit').first().click()
    await expect(page.locator('.sheet-table')).toBeVisible()
    await expect(page.locator('.hit-cell')).toHaveCount(1)
    await expect(page.locator('.hit-cell')).toContainText('蓝鲸计划')

    await page.locator('.searchbox input').fill('VeryHiddenSecret')
    await expect(page.locator('.results-heading')).toContainText('4 处匹配')
    await expect(page.locator('.hit-location .hit-sheet').first()).toHaveText('内部数据')
    await page.locator('.search-hit').first().click()
    await expect(page.locator('.hit-cell')).toContainText('VeryHiddenSecret')

    await page.locator('.searchbox input').fill('')
    await expect(page.locator('.file-row')).toHaveCount(8)
    await page.locator('.searchbox input').focus()
    await page.keyboard.press('Control+K')
    await expect(page.locator('.searchbox input')).toBeFocused()

    await page.getByRole('button', { name: '更新', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('还没有连接版本库')
    await page.getByRole('button', { name: '知道了' }).click()
    await page.getByRole('button', { name: '有提示' }).click()
    await expect(page.getByRole('dialog')).toContainText('文件夹阅读提示')
    await page.getByRole('button', { name: '知道了' }).click()
    expect(pageErrors).toEqual([])
    await app.close()

    // Relaunching with the same userData restores the last workspace.
    running = await launchPocket(userData)
    ;({ app, page, pageErrors } = running)
    await expect(page.locator('.file-row')).toHaveCount(8)
    await waitForIndex(page)
    await expect(page.locator('.welcome')).toHaveCount(0)
    await expect(page).toHaveTitle('SheetPocket')
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(userData, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})
