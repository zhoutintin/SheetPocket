import { randomUUID } from 'node:crypto'
import { dialog } from 'electron'
import { nativeDialogCopy } from '@shared/userMessages'
import type { AppPreferences } from '@shared/prefs'
import type { BrowserWindow } from 'electron'
import type {
  AppInfo,
  VcsDetection,
  VcsKind,
  VcsProgressEvent,
  VcsUpdateResult,
  WorkspaceSnapshot
} from '@shared/types'
import { ServiceError } from './errors'
import type { SettingsStore, WorkspaceCacheStore } from './persistence'
import { VcsService } from './vcs/VcsService'
import { WorkspaceService } from './workspace/WorkspaceService'

export interface ControllerOptions {
  settings: SettingsStore
  cache: WorkspaceCacheStore
  nativePath: string
  parseWorkerPath: string
  searchWorkerPath: string
  previewWorkerPath: string
  appVersion: string
  platform: string
  userDataPath: string
  getWindow: () => BrowserWindow | null
  onSnapshot: (snapshot: WorkspaceSnapshot) => void
  onDetection: (detection: VcsDetection) => void
  onProgress: (event: VcsProgressEvent) => void
  onPreferencesChanged?: (prefs: AppPreferences) => void
}

interface ActiveUpdate {
  runId: string
  kind: VcsKind
  root: string
  abort: AbortController
  cancellable: boolean
}

export class AppController {
  readonly workspace: WorkspaceService
  readonly vcs: VcsService
  private activeUpdate: ActiveUpdate | null = null
  private detectionSequence = 0
  private closed = false

  constructor(private readonly options: ControllerOptions) {
    this.vcs = new VcsService()
    this.workspace = new WorkspaceService({
      cache: options.cache,
      nativePath: options.nativePath,
      parseWorkerPath: options.parseWorkerPath,
      searchWorkerPath: options.searchWorkerPath,
      previewWorkerPath: options.previewWorkerPath,
      emitSnapshot: (snapshot) => options.onSnapshot(snapshot)
    })
  }

  get hasActiveUpdate(): boolean {
    return this.activeUpdate !== null
  }

  private setEmptyDetection(): VcsDetection {
    return {
      targets: [],
      problems: [],
      runtimes: {
        git: { available: false, path: null, version: null },
        svn: { available: false, path: null, version: null }
      },
      checkedAt: Date.now()
    }
  }

  private async refreshDetection(): Promise<VcsDetection> {
    const sequence = ++this.detectionSequence
    const snapshot = this.workspace.getSnapshot()
    const detection =
      snapshot.root && snapshot.status !== 'empty'
        ? await this.vcs.detect(snapshot.root)
        : this.setEmptyDetection()
    if (sequence !== this.detectionSequence) return detection
    if (!this.closed) this.options.onDetection(detection)
    return detection
  }

  async restoreWorkspace(): Promise<WorkspaceSnapshot> {
    await this.options.settings.load()
    const last = this.options.settings.lastWorkspace
    if (!last) return this.workspace.getSnapshot()
    const snapshot = await this.workspace.openWorkspace(last)
    await this.refreshDetection()
    return snapshot
  }

  async chooseWorkspace(): Promise<WorkspaceSnapshot | null> {
    if (this.activeUpdate) {
      throw new ServiceError('VCS_BUSY', 'Wait for the update to finish before switching folders.')
    }
    const window = this.options.getWindow()
    const copy = nativeDialogCopy(this.options.settings.locale)
    const result = await dialog.showOpenDialog(window ?? undefined!, {
      title: copy.chooseFolderTitle,
      buttonLabel: copy.chooseFolderButton,
      properties: ['openDirectory', 'dontAddToRecent']
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const snapshot = await this.workspace.openWorkspace(result.filePaths[0]!)
    if (snapshot.status === 'ready') {
      this.options.settings.setLastWorkspace(snapshot.root)
    }
    await this.refreshDetection()
    return snapshot
  }

  async refreshWorkspace(): Promise<WorkspaceSnapshot> {
    const snapshot = await this.workspace.refresh()
    void this.refreshDetection().catch(() => undefined)
    return snapshot
  }

  async detectVcs(): Promise<VcsDetection> {
    return this.refreshDetection()
  }

  private async emitProgress(event: VcsProgressEvent): Promise<void> {
    if (!this.closed) this.options.onProgress(event)
  }

  private busyResult(kind: VcsKind): VcsUpdateResult {
    return {
      ok: false,
      code: 'busy',
      kind,
      message: 'An update is already running. Please wait for it to finish.',
      detail: null,
      repoRoot: null,
      branch: null,
      upstream: null,
      filesChanged: null,
      commitsBehind: null,
      commitsAhead: null,
      conflicts: []
    }
  }

  async updateVcs(kind: VcsKind, confirmed = false): Promise<VcsUpdateResult> {
    if (this.activeUpdate) return this.busyResult(kind)
    const root = this.workspace.rootPath
    if (!root) {
      return {
        ...this.busyResult(kind),
        code: 'blocked',
        message: 'Choose a folder first.'
      }
    }
    const runId = randomUUID()
    const abort = new AbortController()
    const active: ActiveUpdate = { runId, kind, root, abort, cancellable: true }
    this.activeUpdate = active
    this.workspace.setWatcherSuspended(true)
    try {
      const result = await this.vcs.update({
        kind,
        root,
        confirmed,
        runId,
        signal: abort.signal,
        onProgress: (event) => {
          active.cancellable =
            event.phase === 'preflight' ||
            event.phase === 'fetching' ||
            event.phase === 'comparing'
          void this.emitProgress(event)
        }
      })
      if (this.closed) return result

      if (
        (result.code === 'updated' || result.code === 'conflict') &&
        this.workspace.rootPath === root
      ) {
        await this.emitProgress({
          runId,
          kind,
          phase: 'refreshing',
          message: 'Refreshing the workbook list…'
        })
        try {
          await this.workspace.refresh()
        } catch (error) {
          result.detail = [result.detail, error instanceof Error ? error.message : String(error)]
            .filter(Boolean)
            .join('\n')
        }
      }

      if (this.workspace.rootPath === root) {
        await this.refreshDetection()
      }
      await this.emitProgress({
        runId,
        kind,
        phase: 'done',
        message: result.message
      })
      return result
    } finally {
      active.cancellable = false
      if (this.activeUpdate === active) this.activeUpdate = null
      if (!this.closed) this.workspace.setWatcherSuspended(false)
    }
  }

  cancelVcs(): boolean {
    if (!this.activeUpdate || !this.activeUpdate.cancellable) return false
    this.activeUpdate.cancellable = false
    this.activeUpdate.abort.abort()
    return true
  }

  getPreferences(): AppPreferences {
    return this.options.settings.preferences
  }

  setPreferences(patch: Partial<AppPreferences>): AppPreferences {
    const prefs = this.options.settings.setPreferences(patch)
    this.options.onPreferencesChanged?.(prefs)
    return prefs
  }

  async getAppInfo(): Promise<AppInfo> {
    return {
      version: this.options.appVersion,
      platform: this.options.platform,
      nativeVersion: await this.workspace.getNativeVersion(),
      userDataPath: this.options.userDataPath
    }
  }

  async dispose(): Promise<void> {
    this.closed = true
    this.activeUpdate?.abort.abort()
    await this.workspace.dispose()
    await this.options.settings.flush()
  }
}
