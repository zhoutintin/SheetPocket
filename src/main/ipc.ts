import { ipcMain, shell } from 'electron'
import { z } from 'zod'
import { CHANNELS } from '@shared/channels'
import type { ApiResult, AppError } from '@shared/types'
import { AppController } from './AppController'
import { ServiceError } from './errors'

const sheetWindowSchema = z.object({
  workbookId: z.string().min(1).max(200),
  sheetIndex: z.number().int().min(0).max(100_000),
  startRow: z.number().int().min(1).max(1_048_576),
  startCol: z.number().int().min(1).max(16_384),
  rowCount: z.number().int().min(1).max(1_000),
  colCount: z.number().int().min(1).max(200)
})

const sheetFilterSchema = z.object({
  workbookId: z.string().min(1).max(200),
  sheetIndex: z.number().int().min(0).max(100_000),
  query: z.string().min(1).max(512),
  maxRows: z.number().int().min(1).max(1_000).optional(),
  maxCols: z.number().int().min(1).max(200).optional()
})

const searchSchema = z.object({
  query: z.string().max(512),
  cursor: z.number().int().min(0).max(1_000_000).optional(),
  limit: z.number().int().min(1).max(200).optional()
})

const vcsUpdateSchema = z.object({
  kind: z.enum(['git', 'svn']),
  confirmed: z.boolean().optional()
})

const revealSchema = z.object({ workbookId: z.string().min(1).max(200) })

const settingsPatchSchema = z
  .object({
    theme: z.enum(['light', 'dark']).optional(),
    locale: z.enum(['en', 'zh']).optional()
  })
  .strict()

function toAppError(error: unknown): AppError {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, detail: error.detail }
  }
  if (error instanceof z.ZodError) {
    return {
      code: 'BAD_REQUEST',
      message: 'The request was invalid.',
      detail: error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n')
    }
  }
  console.error('[ipc] unexpected error:', error)
  return {
    code: 'INTERNAL_ERROR',
    message: 'Something unexpected happened. Please try again.',
    detail: error instanceof Error ? error.message : String(error)
  }
}

async function settle<T>(work: () => Promise<T> | T): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await work() }
  } catch (error) {
    return { ok: false, error: toAppError(error) }
  }
}

export function registerIpc(controller: AppController): void {
  ipcMain.handle(CHANNELS.workspaceChoose, () => settle(() => controller.chooseWorkspace()))
  ipcMain.handle(CHANNELS.workspaceRestore, () => settle(() => controller.restoreWorkspace()))
  ipcMain.handle(CHANNELS.workspaceRefresh, () => settle(() => controller.refreshWorkspace()))
  ipcMain.handle(CHANNELS.workbookReveal, (_event, raw: unknown) =>
    settle(async () => {
      const { workbookId } = revealSchema.parse(raw)
      const filePath = await controller.workspace.revealPath(workbookId)
      shell.showItemInFolder(filePath)
      return null
    })
  )
  ipcMain.handle(CHANNELS.sheetWindow, (_event, raw: unknown) =>
    settle(() => controller.workspace.getSheetWindow(sheetWindowSchema.parse(raw)))
  )
  ipcMain.handle(CHANNELS.sheetFilter, (_event, raw: unknown) =>
    settle(() => controller.workspace.filterSheet(sheetFilterSchema.parse(raw)))
  )
  ipcMain.handle(CHANNELS.searchQuery, (_event, raw: unknown) =>
    settle(() => controller.workspace.search(searchSchema.parse(raw)))
  )
  ipcMain.handle(CHANNELS.vcsDetect, () => settle(() => controller.detectVcs()))
  ipcMain.handle(CHANNELS.vcsUpdate, (_event, raw: unknown) =>
    settle(() => {
      const request = vcsUpdateSchema.parse(raw)
      return controller.updateVcs(request.kind, request.confirmed ?? false)
    })
  )
  ipcMain.handle(CHANNELS.vcsCancel, () => settle(() => controller.cancelVcs()))
  ipcMain.handle(CHANNELS.appInfo, () => settle(() => controller.getAppInfo()))
  ipcMain.handle(CHANNELS.settingsGet, () => settle(() => controller.getPreferences()))
  ipcMain.handle(CHANNELS.settingsSet, (_event, raw: unknown) =>
    settle(() => controller.setPreferences(settingsPatchSchema.parse(raw ?? {})))
  )
}
