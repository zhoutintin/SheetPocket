import { expect, test } from '@playwright/test'
import { cp, mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseFolder, fixtureRoot, launchPocket, waitForIndex } from './helpers'

test('sheet tree filter → in-sheet content search → locate and clear', async () => {
  const userData = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-quick-')))
  const workspace = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-quick-ws-')))
  const shotDir = process.env.SHEETPOCKET_SHOT_DIR
  if (shotDir) await mkdir(shotDir, { recursive: true })
  await cp(fixtureRoot, workspace, { recursive: true })
  const running = await launchPocket(userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, workspace)
    await waitForIndex(page)
    if (shotDir) await page.screenshot({ path: join(shotDir, 'workspace-initial.png') })

    const treeFilter = page.getByRole('textbox', { name: 'Search workbooks and sheets' })
    await treeFilter.fill('季度经营.xlsx')
    await expect(page.locator('.tree-search-summary')).toHaveText('1 workbook · 4 sheets')
    await expect(page.locator('.tree-sheet-row')).toHaveCount(4)
    await expect(page.locator('.tree-mark').first()).toHaveText('季度经营.xlsx')
    if (shotDir) await page.screenshot({ path: join(shotDir, 'tree-filter.png') })

    await page.locator('.tree-sheet-row', { hasText: '隐藏明细' }).click()
    await expect(page.locator('.sheet-crumb-sheet')).toHaveText('隐藏明细')
    await expect(page.locator('.sheet-table')).toBeVisible()
    await expect(page.getByRole('columnheader', { name: '编号' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: '说明' })).toBeVisible()
    await expect(page.locator('.sheet-find-status')).toHaveText('3 rows · 2 fields')
    const sheetFind = page.getByRole('textbox', { name: 'Search cells in this sheet' })

    // Ctrl+F focuses the in-sheet find bar; Ctrl+P jumps to the tree filter.
    await page.locator('.grid-scroll').click()
    await page.keyboard.press('Control+F')
    await expect(sheetFind).toBeFocused()
    await page.keyboard.press('Control+P')
    await expect(treeFilter).toBeFocused()

    await sheetFind.fill('蓝鲸')
    await expect(page.locator('.sheet-find-status')).toHaveText(
      'Showing 1 / 3 rows · 2 fields · Located B4'
    )
    await expect(page.locator('.sheet-table tbody tr')).toHaveCount(1)
    await expect(page.locator('.sheet-table .hit-cell')).toContainText('蓝鲸 plan B')
    await expect(page.locator('.sheet-table mark.cell-mark')).toHaveText('蓝鲸')
    await expect(page.getByText('隐藏的财务数据')).toHaveCount(0)
    await expect(page.locator('.match-nav')).toHaveCount(0)
    if (shotDir) await page.screenshot({ path: join(shotDir, 'sheet-find.png') })

    await page.getByRole('button', { name: 'Clear', exact: true }).click()
    await expect(sheetFind).toHaveValue('')
    await expect(page.locator('.sheet-table tbody tr')).toHaveCount(3)
    await expect(page.getByText('隐藏的财务数据')).toBeVisible()
    await expect(page.locator('.sheet-find-status')).toHaveText('3 rows · 2 fields')

    // Multiple matches: Enter / Shift+Enter cycle the located cell.
    await sheetFind.fill('n')
    await expect(page.locator('.match-count')).toHaveText('1 / 2')
    await expect(page.locator('.sheet-find-status')).toContainText('Located B3')
    await sheetFind.press('Enter')
    await expect(page.locator('.match-count')).toHaveText('2 / 2')
    await expect(page.locator('.sheet-find-status')).toContainText('Located B4')
    await sheetFind.press('Shift+Enter')
    await expect(page.locator('.match-count')).toHaveText('1 / 2')
    await expect(page.locator('.sheet-find-status')).toContainText('Located B3')

    await sheetFind.fill('不存在的关键字')
    await expect(page.locator('.grid-state-no-match')).toContainText('No cells match')
    await expect(page.locator('.sheet-find-status')).toHaveText('Showing 0 / 3 rows · 2 fields')
    if (shotDir) await page.screenshot({ path: join(shotDir, 'sheet-find-empty.png') })
    await page.getByRole('button', { name: 'Clear search', exact: true }).click()
    await expect(sheetFind).toHaveValue('')
    await expect(page.locator('.sheet-table tbody tr')).toHaveCount(3)

    // Clearing the tree filter brings the full workbook list back.
    await page.getByRole('button', { name: 'Clear sheet search' }).click()
    await expect(page.locator('.file-row')).toHaveCount(8)
    expect(pageErrors).toEqual([])
  } finally {
    await running.app.close().catch(() => undefined)
    await rm(userData, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(
      () => undefined
    )
    await rm(workspace, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }).catch(
      () => undefined
    )
  }
})
