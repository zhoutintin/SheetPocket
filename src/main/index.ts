import { app, BrowserWindow, dialog, Menu, screen, session } from 'electron'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { AppController } from './AppController'
import { registerIpc } from './ipc'
import {
  SettingsStore,
  WorkspaceCacheStore,
  type WindowBounds
} from './persistence'
import { CHANNELS } from '@shared/channels'
import type { VcsDetection, VcsProgressEvent, WorkspaceSnapshot } from '@shared/types'

app.setName('SheetPocket')
if (process.env.SHEETPOCKET_USER_DATA) {
  app.setPath('userData', resolve(process.env.SHEETPOCKET_USER_DATA))
}
if (process.platform === 'win32') {
  app.setAppUserModelId('com.sheetpocket.desktop')
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
let mainWindow: BrowserWindow | null = null
let controller: AppController | null = null
let settingsStore: SettingsStore | null = null
let isQuitting = false
let closePromptOpen = false
let boundsSaveTimer: NodeJS.Timeout | null = null

function resourcePath(...parts: string[]): string {
  if (app.isPackaged) return join(process.resourcesPath, ...parts)
  return join(app.getAppPath(), 'resources', ...parts)
}

function workerPath(fileName: string): string {
  return join(__dirname, fileName)
}

function rectsIntersect(a: WindowBounds, b: { x: number; y: number; width: number; height: number }): boolean {
  const overlapWidth = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const overlapHeight = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return overlapWidth >= 120 && overlapHeight >= 80
}

function initialWindowOptions(saved: WindowBounds | null): Electron.BrowserWindowConstructorOptions {
  const primary = screen.getPrimaryDisplay().workArea
  const width = Math.max(1000, Math.min(saved?.width ?? 1280, primary.width))
  const height = Math.max(660, Math.min(saved?.height ?? 820, primary.height))
  const options: Electron.BrowserWindowConstructorOptions = {
    width,
    height,
    minWidth: 1000,
    minHeight: 660,
    show: false,
    backgroundColor: '#F5F7F4',
    title: 'SheetPocket',
    useContentSize: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webSecurity: true
    }
  }
  if (
    saved &&
    Number.isFinite(saved.x) &&
    Number.isFinite(saved.y) &&
    screen.getAllDisplays().some((display) =>
      rectsIntersect(
        { x: Math.round(saved.x), y: Math.round(saved.y), width, height },
        display.workArea
      )
    )
  ) {
    options.x = Math.round(saved.x)
    options.y = Math.round(saved.y)
  }
  if (process.platform === 'win32') {
    options.titleBarStyle = 'hidden'
    options.titleBarOverlay = {
      color: '#F5F7F4',
      symbolColor: '#33423A',
      height: 56
    }
  }
  const iconPath = resourcePath('icon.png')
  if (existsSync(iconPath)) options.icon = iconPath
  return options
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return
  if (mainWindow.webContents.isDestroyed()) return
  mainWindow.webContents.send(channel, payload)
}

function saveWindowStateNow(): void {
  if (!mainWindow || mainWindow.isDestroyed() || !settingsStore) return
  const bounds = mainWindow.getNormalBounds()
  settingsStore.setWindowBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    maximized: mainWindow.isMaximized()
  })
}

function scheduleWindowStateSave(): void {
  if (boundsSaveTimer) clearTimeout(boundsSaveTimer)
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null
    saveWindowStateNow()
  }, 250)
}

function createWindow(settings: SettingsStore): BrowserWindow {
  const window = new BrowserWindow(initialWindowOptions(settings.windowBounds))
  if (settings.windowBounds?.maximized) window.maximize()

  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('resize', scheduleWindowStateSave)
  window.on('move', scheduleWindowStateSave)
  window.on('maximize', scheduleWindowStateSave)
  window.on('unmaximize', scheduleWindowStateSave)
  window.on('close', (event) => {
    saveWindowStateNow()
    if (!isQuitting && controller?.hasActiveUpdate) {
      event.preventDefault()
      if (!closePromptOpen) {
        closePromptOpen = true
        void dialog
          .showMessageBox(window, {
            type: 'info',
            title: 'Update still running',
            message: 'An update is still running. Please wait for it to finish before closing.',
            detail: 'You can return to the window and cancel the remote fetch.',
            buttons: ['Got it'],
            noLink: true
          })
          .finally(() => {
            closePromptOpen = false
          })
      }
    }
  })
  window.on('closed', () => {
    mainWindow = null
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    const current = window.webContents.getURL()
    if (url !== current) event.preventDefault()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return window
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && settingsStore) {
    mainWindow = createWindow(settingsStore)
  }
})

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

app.on('before-quit', (event) => {
  if (isQuitting) return
  isQuitting = true
  event.preventDefault()
  if (boundsSaveTimer) {
    clearTimeout(boundsSaveTimer)
    boundsSaveTimer = null
  }
  void (async () => {
    try {
      await controller?.dispose()
    } catch (error) {
      console.warn('[app] dispose failed:', error)
    }
    app.quit()
  })()
})

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)
    const userDataPath = app.getPath('userData')
    const settings = new SettingsStore(join(userDataPath, 'settings.json'))
    await settings.load()
    settingsStore = settings
    const cache = new WorkspaceCacheStore(userDataPath)
    const nativePath = process.env.SHEETPOCKET_NATIVE_PATH
      ? resolve(process.env.SHEETPOCKET_NATIVE_PATH)
      : resourcePath('native', 'sheetpocket_native.node')

    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false)
    })
    session.defaultSession.setPermissionCheckHandler(() => false)

    controller = new AppController({
      settings,
      cache,
      nativePath,
      parseWorkerPath: workerPath('excel-parse.worker.js'),
      searchWorkerPath: workerPath('search.worker.js'),
      previewWorkerPath: workerPath('excel-preview.worker.js'),
      vcsResourcesDir: resourcePath('vcs'),
      appVersion: app.getVersion(),
      platform: process.platform,
      userDataPath,
      getWindow: () => mainWindow,
      onSnapshot: (snapshot: WorkspaceSnapshot) =>
        sendToRenderer(CHANNELS.workspaceState, snapshot),
      onDetection: (detection: VcsDetection) =>
        sendToRenderer(CHANNELS.vcsDetection, detection),
      onProgress: (event: VcsProgressEvent) => sendToRenderer(CHANNELS.vcsProgress, event)
    })
    registerIpc(controller)
    mainWindow = createWindow(settings)
  })
}
