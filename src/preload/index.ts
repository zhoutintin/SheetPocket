import { contextBridge, ipcRenderer } from 'electron'
import { CHANNELS } from '@shared/channels'
import type {
  ApiResult,
  SheetPocketApi,
  VcsDetection,
  VcsProgressEvent,
  WorkspaceSnapshot
} from '@shared/types'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: SheetPocketApi = {
  workspace: {
    choose: () =>
      ipcRenderer.invoke(CHANNELS.workspaceChoose) as Promise<ApiResult<WorkspaceSnapshot | null>>,
    restore: () =>
      ipcRenderer.invoke(CHANNELS.workspaceRestore) as Promise<ApiResult<WorkspaceSnapshot>>,
    refresh: () =>
      ipcRenderer.invoke(CHANNELS.workspaceRefresh) as Promise<ApiResult<WorkspaceSnapshot>>,
    onState: (callback) =>
      subscribe<WorkspaceSnapshot>(CHANNELS.workspaceState, callback)
  },
  workbook: {
    reveal: (workbookId) =>
      ipcRenderer.invoke(CHANNELS.workbookReveal, { workbookId }) as Promise<ApiResult<null>>
  },
  sheet: {
    window: (request) => ipcRenderer.invoke(CHANNELS.sheetWindow, request),
    filter: (request) => ipcRenderer.invoke(CHANNELS.sheetFilter, request)
  },
  search: {
    query: (request) => ipcRenderer.invoke(CHANNELS.searchQuery, request)
  },
  vcs: {
    detect: () => ipcRenderer.invoke(CHANNELS.vcsDetect) as Promise<ApiResult<VcsDetection>>,
    update: (request) =>
      ipcRenderer.invoke(CHANNELS.vcsUpdate, request) as Promise<
        ApiResult<import('@shared/types').VcsUpdateResult>
      >,
    cancel: () => ipcRenderer.invoke(CHANNELS.vcsCancel) as Promise<ApiResult<boolean>>,
    onProgress: (callback) =>
      subscribe<VcsProgressEvent>(CHANNELS.vcsProgress, callback),
    onDetection: (callback) => subscribe<VcsDetection>(CHANNELS.vcsDetection, callback)
  },
  app: {
    info: () =>
      ipcRenderer.invoke(CHANNELS.appInfo) as Promise<ApiResult<import('@shared/types').AppInfo>>
  },
  settings: {
    get: () =>
      ipcRenderer.invoke(CHANNELS.settingsGet) as Promise<
        ApiResult<import('@shared/prefs').AppPreferences>
      >,
    set: (patch) =>
      ipcRenderer.invoke(CHANNELS.settingsSet, patch) as Promise<
        ApiResult<import('@shared/prefs').AppPreferences>
      >
  }
}

contextBridge.exposeInMainWorld('sheetpocket', api)
