import { expect, test } from '@playwright/test'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseFolder, launchPocket, waitForIndex } from './helpers'

const XLSX = require('xlsx') as typeof import('xlsx')

test('sheet header shows a comment badge and exposes the comment text', async () => {
  const userData = await realpath(await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-comments-')))
  const workspace = await mkdtemp(join(tmpdir(), 'sheetpocket-e2e-comments-ws-'))
  await mkdir(workspace, { recursive: true })
  const workbook = XLSX.utils.book_new()
  const sheet = XLSX.utils.aoa_to_sheet([
    ['字段A', '字段B'],
    ['1', '2']
  ])
  sheet['A1']!.c = [{ a: '策划', t: '表头批注原文' }]
  XLSX.utils.book_append_sheet(workbook, sheet, '批注表')
  XLSX.writeFile(workbook, join(workspace, '批注表.xlsx'), { bookType: 'xlsx' })

  const running = await launchPocket(userData)
  try {
    const { app, page, pageErrors } = running
    await chooseFolder(app, page, workspace)
    await expect(page.locator('.file-row')).toHaveCount(1)
    await waitForIndex(page)
    await page.locator('.file-row').click()
    await expect(page.locator('.sheet-card')).toHaveCount(1)
    await page.locator('.sheet-card').click()
    await expect(page.locator('.sheet-table')).toBeVisible()

    const header = page.getByRole('columnheader', { name: '字段A' })
    await expect(header).toBeVisible()
    await expect(header.locator('.grid-col-comment')).toBeVisible()
    expect(await header.getAttribute('title')).toContain('表头批注原文')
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
