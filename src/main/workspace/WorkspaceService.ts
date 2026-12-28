import { watch, type FSWatcher } from 'node:fs'
import { access, rm } from 'node:fs/promises'
import { cpus } from 'node:os'
import { basename, resolve } from 'node:path'
import type {
  IndexProgress,
  NativeCachedParse,
  NativePreviewWindow,
  NativeSearchDoc,
  NativeSearchHit,
  NativeSearchResponse,
  SearchHit,
  SearchRequest,
  SearchResponse,
  SheetFilterRequest,
  SheetFilterResponse,
  SheetSummary,
  SheetWindow,
  SheetWindowRequest,
  UserIssue,
  WorkbookSummary,
  WorkspaceCacheFile,
  WorkspaceSnapshot,
  WorkspaceStats
} from '@shared/types'
import { cellAddress } from '@shared/cells'
import { ServiceError } from '../errors'
import type { WorkspaceCacheStore } from '../persistence'
import { RpcWorker } from '../workers/RpcWorker'
import { RpcWorkerPool } from '../workers/RpcWorkerPool'
import { SearchShardPool } from '../workers/SearchShardPool'
import { scanWorkspace, type ScannedFile, WorkspaceAccessError } from './scanner'

export const PARSER_VERSION = 'sheetpocket-native-0.1.0'
const CACHE_VERSION = 3
const MAX_SEARCH_HITS = 5_000
const MAX_QUERY_LENGTH = 512
const EMIT_INTERVAL_MS = 70
const WATCH_DEBOUNCE_MS = 550
const CACHE_WRITE_DELAY_MS = 1_500
const INDEX_BATCH_SIZE = 8
const INDEX_BATCH_DOCS = 40_000

const LARGE_FILE_BYTES = 20 * 1024 * 1024

function parsePoolSize(): number {
  return Math.max(4, Math.min(8, cpus().length - 1))
}

function searchShardCount(requested: number | undefined): number {
  if (Number.isInteger(requested) && (requested ?? 0) > 0) {
    return Math.min(8, requested as number)
  }
  return Math.max(1, Math.min(4, cpus().length - 1))
}

export interface WorkspaceServiceOptions {
  cache: WorkspaceCacheStore
  nativePath: string
  parseWorkerPath: string
  searchWorkerPath: string
  previewWorkerPath: string
  searchShardCount?: number
  emitSnapshot: (snapshot: WorkspaceSnapshot) => void
}

interface Entry {
  file: ScannedFile
  summary: WorkbookSummary
  docs: NativeSearchDoc[] | null
  docCount: number
  indexAttempts: number
  processed: boolean
  indexed: boolean
}

interface SeedEntry {
  fingerprint: string
  summary: WorkbookSummary
  docs: NativeSearchDoc[] | null
  docCount: number
}

function emptyStats(): WorkspaceStats {
  return {
    totalWorkbooks: 0,
    totalSheets: 0,
    readyWorkbooks: 0,
    indexingWorkbooks: 0,
    failedWorkbooks: 0,
    skippedDirectories: 0
  }
}

function emptyIndex(): IndexProgress {
  return { state: 'idle', completed: 0, total: 0, docs: 0 }
}

function emptySnapshot(): WorkspaceSnapshot {
  return {
    root: '',
    name: '',
    status: 'empty',
    generation: 0,
    scannedAt: null,
    workbooks: [],
    stats: emptyStats(),
    index: emptyIndex(),
    issues: [],
    watcher: 'off',
    fatalError: null
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function samePath(a: string, b: string): boolean {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function rootName(root: string): string {
  return basename(root) || root
}

function normalizedSheets(sheets: SheetSummary[] | undefined): SheetSummary[] {
  if (!Array.isArray(sheets)) return []
  return sheets.map((sheet) => ({
    index: sheet.index,
    name: sheet.name,
    visibility: sheet.visibility,
    kind: sheet.kind,
    rowCount: sheet.rowCount,
    colCount: sheet.colCount,
    firstRow: sheet.firstRow,
    firstCol: sheet.firstCol,
    preview: sheet.preview ?? null
  }))
}

function normalizedDocs(docs: NativeSearchDoc[] | undefined): NativeSearchDoc[] {
  if (!Array.isArray(docs)) return []
  // Both the native parser and our cache writer already produce this exact
  // shape. Rebuilding millions of tiny objects here only adds startup time
  // and memory churn; the version/parser checks above guard the cache.
  return docs
}

function friendlyParseIssue(error: unknown): UserIssue {
  const raw = errorText(error)
  if (/password|encrypted|encrypt|密码|加密/i.test(raw)) {
    return {
      code: 'password-protected',
      message: 'This workbook is password-protected and cannot be previewed or searched.',
      detail: raw
    }
  }
  if (/zip|eocd|invalid|unsupported|format|cannot|无法打开工作簿|无法读取子表|could not open workbook|could not read sheet/i.test(raw)) {
    return {
      code: 'workbook-unreadable',
      message: 'This workbook could not be read. It may be damaged or use an unsupported format.',
      detail: raw
    }
  }
  return {
    code: 'workbook-unreadable',
    message: 'This workbook could not be read.',
    detail: raw
  }
}

function countDiffFiles(stdout: string): number {
  const trimmed = stdout.trim()
  if (!trimmed) return 0
  return trimmed.split(/\r?\n/).filter(Boolean).length
}

/**
 * Owns the active folder: recursive scan, native parse/index workers, search,
 * preview windows, watching and local cache. All file access remains in main.
 */
export class WorkspaceService {
  private current = emptySnapshot()
  private root = ''
  private entries = new Map<string, Entry>()
  private order: string[] = []
  private generation = 0
  private openRevision = 0
  private switchEpoch = 0
  private currentRevision = 0
  private skippedDirectories = 0
  private watcher: FSWatcher | null = null
  private watcherSuspended = false
  private watchTimer: NodeJS.Timeout | null = null
  private cacheTimer: NodeJS.Timeout | null = null
  private emitTimer: NodeJS.Timeout | null = null
  private refreshAgain = false
  private refreshPromise: Promise<void> | null = null
  private cacheWriteChain: Promise<void> = Promise.resolve()
  private cacheDirty = false
  private disposed = false
  private parserPool: RpcWorkerPool
  private searchPool: SearchShardPool
  private previewWorker: RpcWorker
  private indexQueues: Entry[][] = []
  private indexPumps: Array<Promise<void> | null> = []
  private shardRestartCounts: number[] = []
  private indexSchedulerEpoch = 0
  private largeParseChain: Promise<void> = Promise.resolve()

  constructor(private readonly options: WorkspaceServiceOptions) {
    this.parserPool = new RpcWorkerPool(
      options.parseWorkerPath,
      { nativePath: options.nativePath },
      parsePoolSize(),
      'Excel parser'
    )
    this.searchPool = new SearchShardPool(
      options.searchWorkerPath,
      { nativePath: options.nativePath },
      searchShardCount(options.searchShardCount)
    )
    this.indexQueues = Array.from({ length: this.searchPool.size }, () => [])
    this.indexPumps = Array.from({ length: this.searchPool.size }, () => null)
    this.shardRestartCounts = Array.from({ length: this.searchPool.size }, () => 0)
    this.previewWorker = new RpcWorker(
      options.previewWorkerPath,
      { nativePath: options.nativePath },
      'Sheet preview'
    )
  }

  getSnapshot(): WorkspaceSnapshot {
    return this.current
  }

  get rootPath(): string {
    return this.root
  }

  get generationId(): number {
    return this.generation
  }

  private isCurrent(generation: number, revision: number): boolean {
    return !this.disposed && generation === this.generation && revision === this.currentRevision
  }

  private resetWorkers(): void {
    this.parserPool.reset()
    this.searchPool.reset()
    this.previewWorker.dispose()
    this.resetIndexScheduler()
    this.previewWorker = new RpcWorker(
      this.options.previewWorkerPath,
      { nativePath: this.options.nativePath },
      'Sheet preview'
    )
  }

  private resetIndexScheduler(): void {
    this.indexSchedulerEpoch += 1
    this.indexQueues = Array.from({ length: this.searchPool.size }, () => [])
    this.indexPumps = Array.from({ length: this.searchPool.size }, () => null)
    this.shardRestartCounts = Array.from({ length: this.searchPool.size }, () => 0)
  }

  private clearWatchTimer(): void {
    if (this.watchTimer) {
      clearTimeout(this.watchTimer)
      this.watchTimer = null
    }
  }

  private clearCacheTimer(): void {
    if (this.cacheTimer) {
      clearTimeout(this.cacheTimer)
      this.cacheTimer = null
    }
  }

  private clearEmitTimer(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer)
      this.emitTimer = null
    }
  }

  private stopWatcher(): void {
    this.clearWatchTimer()
    if (!this.watcher) return
    const watcher = this.watcher
    this.watcher = null
    watcher.removeAllListeners()
    try {
      watcher.close()
    } catch {
      // Already closed.
    }
  }

  private startWatcher(generation: number, revision: number): void {
    this.stopWatcher()
    if (this.watcherSuspended || !this.root) {
      this.current.watcher = 'off'
      return
    }
    try {
      const watcher = watch(
        this.root,
        { recursive: true, persistent: true, encoding: 'utf8' },
        (_eventType, filename) => {
          if (!this.isCurrent(generation, revision) || this.watcherSuspended) return
          if (typeof filename === 'string' && this.ignoredWatchPath(filename)) return
          this.scheduleWatchRefresh(generation, revision)
        }
      )
      watcher.on('error', (error) => {
        if (!this.isCurrent(generation, revision)) return
        this.current.watcher = 'degraded'
        this.pushRuntimeIssue({
          code: 'watcher-unavailable',
          message: 'Auto-refresh is unavailable. Use Refresh to update manually.',
          detail: errorText(error)
        })
        this.scheduleEmit()
      })
      watcher.on('close', () => {
        if (this.watcher === watcher && this.isCurrent(generation, revision) && !this.watcherSuspended) {
          this.watcher = null
          this.current.watcher = 'degraded'
          this.scheduleEmit()
        }
      })
      this.watcher = watcher
      this.current.watcher = 'watching'
    } catch (error) {
      this.current.watcher = 'degraded'
      this.pushRuntimeIssue({
        code: 'watcher-unavailable',
        message: 'Auto-refresh is unavailable. Use Refresh to update manually.',
        detail: errorText(error)
      })
    }
  }

  private ignoredWatchPath(filename: string): boolean {
    if (filename.includes('~$')) return true
    return /(^|[\\/])\.(?:git|svn)([\\/]|$)/i.test(filename)
  }

  private scheduleWatchRefresh(generation: number, revision: number): void {
    if (this.watcherSuspended) return
    this.clearWatchTimer()
    this.watchTimer = setTimeout(() => {
      this.watchTimer = null
      if (!this.isCurrent(generation, revision) || this.watcherSuspended) return
      void this.refresh().catch((error) => {
        console.warn('[workspace] watch refresh failed:', error)
      })
    }, WATCH_DEBOUNCE_MS)
  }

  private pushRuntimeIssue(issue: UserIssue): void {
    if (this.current.issues.some((existing) => existing.code === issue.code)) return
    this.current.issues.push(issue)
    if (this.current.issues.length > 80) this.current.issues = this.current.issues.slice(0, 80)
  }

  setWatcherSuspended(suspended: boolean): void {
    if (this.disposed) return
    if (this.watcherSuspended === suspended) return
    this.watcherSuspended = suspended
    if (suspended) {
      this.stopWatcher()
      this.current.watcher = 'off'
      this.scheduleEmit()
      return
    }
    if (this.root && this.current.status === 'ready') {
      this.startWatcher(this.generation, this.currentRevision)
      this.scheduleEmit()
    }
  }

  private scheduleEmit(): void {
    if (this.disposed || this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      this.emitNow()
    }, EMIT_INTERVAL_MS)
  }

  private emitNow(): void {
    this.clearEmitTimer()
    this.syncDerived()
    this.options.emitSnapshot(this.current)
  }

  private syncDerived(): void {
    const workbooks: WorkbookSummary[] = []
    let ready = 0
    let indexing = 0
    let failed = 0
    let totalSheets = 0
    let processed = 0
    let docs = 0

    for (const id of this.order) {
      const entry = this.entries.get(id)
      if (!entry) continue
      const summary = entry.summary
      workbooks.push(summary)
      totalSheets += summary.sheets.length
      if (summary.state === 'ready') ready += 1
      else if (summary.state === 'error') failed += 1
      else indexing += 1
      if (entry.processed) processed += 1
      if (entry.indexed) docs += entry.docCount
    }

    const total = workbooks.length
    let indexState: IndexProgress['state']
    if (this.current.status !== 'ready' || total === 0) {
      indexState = 'idle'
    } else {
      indexState = processed >= total ? 'ready' : 'building'
    }

    this.current.workbooks = workbooks
    this.current.stats = {
      totalWorkbooks: total,
      totalSheets,
      readyWorkbooks: ready,
      indexingWorkbooks: indexing,
      failedWorkbooks: failed,
      skippedDirectories: this.skippedDirectories
    }
    this.current.index = {
      state: indexState,
      completed: processed,
      total,
      docs
    }
  }

  private errorSnapshot(root: string, generation: number, error: unknown): WorkspaceSnapshot {
    const accessError = error instanceof WorkspaceAccessError ? error : null
    const detail =
      accessError?.cause instanceof Error
        ? accessError.cause.message
        : errorText(error)
    return {
      ...emptySnapshot(),
      root,
      name: rootName(root),
      status: 'error',
      generation,
      scannedAt: Date.now(),
      fatalError: {
        code: accessError?.code ?? 'WORKSPACE_OPEN_FAILED',
        message: accessError?.message ?? 'This folder could not be opened.',
        detail
      }
    }
  }

  async openWorkspace(inputRoot: string): Promise<WorkspaceSnapshot> {
    if (this.disposed) throw new ServiceError('APP_CLOSING', 'The app is closing.')
    const root = resolve(inputRoot)
    this.switchEpoch += 1
    this.refreshAgain = false
    return this.performOpen(root, { quiet: false, seedEntries: null })
  }

  private async performOpen(
    root: string,
    options: { quiet: boolean; seedEntries: Map<string, Entry> | null }
  ): Promise<WorkspaceSnapshot> {
    const revision = ++this.openRevision
    const generation = ++this.generation
    this.currentRevision = revision
    this.root = root
    this.stopWatcher()
    this.clearCacheTimer()
    this.clearEmitTimer()
    this.resetWorkers()
    this.largeParseChain = Promise.resolve()
    this.entries = new Map()
    this.order = []
    this.skippedDirectories = 0
    this.cacheDirty = false

    if (!options.quiet) {
      this.current = {
        ...emptySnapshot(),
        root,
        name: rootName(root),
        status: 'scanning',
        generation
      }
      this.emitNow()
    }

    // Never let an older cache writer race a workspace switch.
    await this.cacheWriteChain.catch(() => undefined)
    if (revision !== this.openRevision) return this.current

    let scan
    try {
      scan = await scanWorkspace(root)
    } catch (error) {
      if (revision !== this.openRevision) return this.current
      this.current = this.errorSnapshot(root, generation, error)
      this.emitNow()
      return this.current
    }
    if (revision !== this.openRevision) return this.current

    let diskCache: WorkspaceCacheFile | null = null
    if (!options.seedEntries) {
      const cached = await this.options.cache.readManifest()
      if (revision !== this.openRevision) return this.current
      if (cached) {
        const validCache =
          (cached.version === CACHE_VERSION || cached.version === 2) &&
          cached.parserVersion === PARSER_VERSION &&
          samePath(cached.root, root)
        if (validCache) {
          diskCache = cached
        } else {
          await this.options.cache.clear().catch(() => undefined)
        }
      }
    }

    const oldEntries = options.seedEntries ?? null
    const diskEntries = new Map<string, SeedEntry>()
    if (diskCache) {
      for (const entry of diskCache.entries) {
        if (
          entry &&
          entry.summary &&
          entry.summary.state === 'ready' &&
          entry.summary.id
        ) {
          diskEntries.set(entry.summary.id, {
            fingerprint: entry.fingerprint,
            summary: entry.summary,
            docs: entry.docs ?? null,
            docCount: entry.docCount ?? entry.docs?.length ?? 0
          })
        }
      }
    }

    const entries = new Map<string, Entry>()
    for (const file of scan.files) {
      const seedFromMemory = oldEntries?.get(file.id) ?? null
      const seed: SeedEntry | null = seedFromMemory
        ? {
            fingerprint: seedFromMemory.file.fingerprint,
            summary: seedFromMemory.summary,
            docs: seedFromMemory.docs,
            docCount: seedFromMemory.docCount
          }
        : diskEntries.get(file.id) ?? null
      const reusable =
        seed !== null &&
        seed.fingerprint === file.fingerprint &&
        seed.summary.state === 'ready'

      if (reusable && seed) {
        entries.set(file.id, {
          file,
          summary: {
            ...seed.summary,
            name: file.name,
            relativePath: file.relativePath,
            directory: file.directory,
            size: file.size,
            mtimeMs: file.mtimeMs,
            state: 'ready',
            error: null
          },
          docs: seed.docs ? normalizedDocs(seed.docs) : null,
          docCount: seed.docCount,
          indexAttempts: 0,
          processed: false,
          indexed: false
        })
      } else {
        entries.set(file.id, {
          file,
          summary: {
            id: file.id,
            name: file.name,
            relativePath: file.relativePath,
            directory: file.directory,
            size: file.size,
            mtimeMs: file.mtimeMs,
            state: 'indexing',
            sheets: [],
            error: null
          },
          docs: null,
          docCount: 0,
          indexAttempts: 0,
          processed: false,
          indexed: false
        })
      }
    }

    this.entries = entries
    this.order = scan.files.map((file) => file.id)
    this.skippedDirectories = scan.skippedDirectories
    this.root = root
    this.current = {
      ...emptySnapshot(),
      root,
      name: rootName(root),
      status: 'ready',
      generation,
      scannedAt: Date.now(),
      issues: scan.issues.slice(0, 80),
      watcher: 'off'
    }
    this.syncDerived()
    this.startWatcher(generation, revision)
    this.emitNow()

    if (entries.size === 0) {
      this.scheduleCacheWrite(0)
    } else {
      void this.hydrateAndParse(generation, revision)
    }
    return this.current
  }

  private async hydrateAndParse(generation: number, revision: number): Promise<void> {
    try {
      const pending: Entry[] = []
      for (const entry of this.entries.values()) {
        if (entry.summary.state === 'ready') {
          this.enqueueIndex(entry, generation, revision)
        } else if (entry.summary.state === 'indexing') {
          pending.push(entry)
        }
      }
      const large = pending
        .filter((entry) => entry.file.size >= LARGE_FILE_BYTES)
        .sort((left, right) => right.file.size - left.file.size)
      const small = pending
        .filter((entry) => entry.file.size < LARGE_FILE_BYTES)
        .sort((left, right) => left.file.size - right.file.size)
      for (const entry of [...large, ...small]) {
        void this.parseEntry(entry, generation, revision)
        // Let a large parse start before the many small jobs fill the pool.
        // It occupies the serialised large-file lane while other workers keep
        // taking small workbooks.
        if (entry.file.size >= LARGE_FILE_BYTES) await Promise.resolve()
      }
    } catch (error) {
      if (this.isCurrent(generation, revision)) {
        this.pushRuntimeIssue({
          code: 'indexing-failed',
          message: 'Search indexing ran into a problem. Click Refresh to try again.',
          detail: errorText(error)
        })
        this.scheduleEmit()
      }
    }
  }

  private enqueueIndex(entry: Entry, generation: number, revision: number): void {
    if (!this.isCurrent(generation, revision)) return
    const shard = this.searchPool.shardFor(entry.file.id)
    const queue = this.indexQueues[shard]
    if (!queue) return
    queue.push(entry)
    this.ensureShardPump(shard, generation, revision)
  }

  private ensureShardPump(shard: number, generation: number, revision: number): void {
    if (this.indexPumps[shard]) return
    const epoch = this.indexSchedulerEpoch
    const pump = this.pumpShard(shard, generation, revision, epoch)
    this.indexPumps[shard] = pump
    void pump
      .finally(() => {
        if (epoch !== this.indexSchedulerEpoch) return
        if (this.indexPumps[shard] === pump) this.indexPumps[shard] = null
        if ((this.indexQueues[shard]?.length ?? 0) > 0 && this.isCurrent(generation, revision)) {
          this.ensureShardPump(shard, generation, revision)
        }
      })
      .catch(() => undefined)
  }

  private takeShardBatch(queue: Entry[]): Entry[] {
    const batch: Entry[] = []
    let docs = 0
    while (queue.length > 0 && batch.length < INDEX_BATCH_SIZE) {
      const next = queue[0]
      if (!next) break
      const nextDocs = next.docCount
      if (batch.length > 0 && docs + nextDocs > INDEX_BATCH_DOCS) break
      queue.shift()
      batch.push(next)
      docs += nextDocs
    }
    return batch
  }

  private async pumpShard(
    shard: number,
    generation: number,
    revision: number,
    epoch: number
  ): Promise<void> {
    while (epoch === this.indexSchedulerEpoch && this.isCurrent(generation, revision)) {
      const queue = this.indexQueues[shard]
      if (!queue || queue.length === 0) {
        this.shardRestartCounts[shard] = 0
        return
      }
      const batch = this.takeShardBatch(queue).filter(
        (entry) => this.entries.get(entry.file.id) === entry && !entry.processed
      )
      if (batch.length === 0) continue
      try {
        const cached = batch.filter((entry) => entry.docs === null)
        const fresh = batch.filter((entry) => entry.docs !== null)
        if (cached.length > 0) {
          await this.searchPool.addCachedWorkbooksOnShard(
            shard,
            cached.map((entry) => ({
              workbookId: entry.file.id,
              shardPath: this.options.cache.shardPath(entry.file.id),
              indexPath: this.options.cache.indexPath(entry.file.id)
            }))
          )
        }
        if (fresh.length > 0) {
          await this.searchPool.addWorkbooksOnShard(
            shard,
            fresh.map((entry) => ({
              workbookId: entry.file.id,
              docs: entry.docs ?? [],
              indexPath: this.options.cache.indexPath(entry.file.id)
            }))
          )
        }
        if (!this.isCurrent(generation, revision)) return
        for (const entry of batch) {
          if (this.entries.get(entry.file.id) !== entry) continue
          this.markProcessed(entry, true)
        }
      } catch (error) {
        if (this.searchPool.isShardAlive(shard)) {
          this.recoverIndexBatch(batch, generation, revision, error)
        } else {
          this.recoverIndexShard(shard, generation, revision, error)
        }
      }
    }
  }

  private recoverIndexShard(
    shard: number,
    generation: number,
    revision: number,
    error: unknown
  ): void {
    if (!this.isCurrent(generation, revision)) return
    const entries = [...this.entries.values()].filter(
      (entry) =>
        entry.summary.state === 'ready' && this.searchPool.shardFor(entry.file.id) === shard
    )
    this.searchPool.restartShard(shard)
    if ((this.shardRestartCounts[shard] ?? 0) >= 1) {
      this.indexQueues[shard] = []
      for (const entry of entries) {
        this.failIndex(entry, generation, revision, error)
      }
      return
    }
    this.shardRestartCounts[shard] = (this.shardRestartCounts[shard] ?? 0) + 1
    for (const entry of entries) {
      entry.processed = false
      entry.indexed = false
    }
    this.indexQueues[shard] = entries
    this.syncDerived()
    this.scheduleEmit()
  }

  private recoverIndexBatch(
    batch: Entry[],
    generation: number,
    revision: number,
    error: unknown
  ): void {
    if (!this.isCurrent(generation, revision)) return
    for (const entry of batch) {
      if (this.entries.get(entry.file.id) !== entry) continue
      if (entry.indexAttempts >= 1) {
        this.failIndex(entry, generation, revision, error)
        continue
      }
      entry.indexAttempts += 1
      entry.docs = null
      entry.summary = {
        ...entry.summary,
        state: 'indexing',
        sheets: [],
        error: null
      }
      void this.parseEntry(entry, generation, revision)
    }
  }

  private failIndex(
    entry: Entry,
    generation: number,
    revision: number,
    error: unknown
  ): void {
    if (!this.isCurrent(generation, revision) || this.entries.get(entry.file.id) !== entry) return
    const issue = friendlyParseIssue(error)
    this.cacheDirty = true
    entry.summary = {
      ...entry.summary,
      state: 'error',
      sheets: [],
      error: {
        code: 'indexing-failed',
        message: 'The workbook was read, but it could not be added to the search index. Click Refresh to try again.',
        detail: issue.detail ?? issue.message
      }
    }
    entry.docs = []
    entry.docCount = 0
    this.markProcessed(entry, false)
  }

  private async parseEntry(entry: Entry, generation: number, revision: number): Promise<void> {
    const run = async (): Promise<void> => {
      const parsed = await this.parserPool.call<NativeCachedParse>(
        'parseWorkbookToCache',
        {
          path: entry.file.absolutePath,
          shardPath: this.options.cache.shardPath(entry.file.id)
        },
        180_000
      )
      if (!this.isCurrent(generation, revision) || this.entries.get(entry.file.id) !== entry) return
      entry.docs = parsed.docs ? normalizedDocs(parsed.docs) : null
      entry.docCount = parsed.docCount
      entry.summary = {
        ...entry.summary,
        state: 'ready',
        sheets: normalizedSheets(parsed.sheets),
        error: null
      }
      this.cacheDirty = true
      this.scheduleEmit()
      // A parsed workbook has fresh docs in its shard; any previously saved
      // index for this workbook is stale and must be rebuilt from those docs.
      await rm(this.options.cache.indexPath(entry.file.id), { force: true }).catch(() => undefined)
      if (!this.isCurrent(generation, revision) || this.entries.get(entry.file.id) !== entry) return
      this.enqueueIndex(entry, generation, revision)
    }

    try {
      if (entry.file.size >= LARGE_FILE_BYTES) {
        const previous = this.largeParseChain
        let release: () => void = () => undefined
        this.largeParseChain = new Promise<void>((resolve) => {
          release = resolve
        })
        await previous
        try {
          await run()
        } finally {
          release()
        }
      } else {
        await run()
      }
    } catch (error) {
      if (!this.isCurrent(generation, revision) || this.entries.get(entry.file.id) !== entry) return
      entry.summary = {
        ...entry.summary,
        state: 'error',
        sheets: [],
        error: friendlyParseIssue(error)
      }
      entry.docs = []
      entry.docCount = 0
      this.markProcessed(entry, false)
    }
  }

  private markProcessed(entry: Entry, indexed: boolean): void {
    if (entry.processed) return
    entry.processed = true
    entry.indexed = indexed
    this.syncDerived()
    this.scheduleEmit()
    if (this.current.index.state === 'ready') {
      this.scheduleCacheWrite()
    }
  }

  private scheduleCacheWrite(delay = CACHE_WRITE_DELAY_MS): void {
    if (this.disposed) return
    this.clearCacheTimer()
    const revision = this.currentRevision
    this.cacheTimer = setTimeout(() => {
      this.cacheTimer = null
      if (revision !== this.currentRevision) return
      void this.flushCache()
    }, delay)
  }

  private async flushCache(): Promise<void> {
    if (!this.root || this.current.status !== 'ready') return
    this.syncDerived()
    if (this.current.index.state !== 'ready' && this.entries.size > 0) return
    if (!this.cacheDirty) return
    const root = this.root
    const entries: NonNullable<WorkspaceCacheFile['entries']> = []
    for (const entry of this.entries.values()) {
      if (entry.summary.state === 'ready') {
        entries.push({
          fingerprint: entry.file.fingerprint,
          summary: entry.summary,
          docCount: entry.docCount,
          ...(entry.docs ? { docs: entry.docs } : {})
        })
      }
    }
    const payload: WorkspaceCacheFile = {
      version: CACHE_VERSION,
      parserVersion: PARSER_VERSION,
      root,
      savedAt: Date.now(),
      entries
    }
    // A cache hit alone is not a change: avoid re-serializing hundreds of MB.
    // A parse that lands while this write runs sets the flag and schedules again.
    this.cacheDirty = false
    const writeJob = this.cacheWriteChain
      .then(() => this.options.cache.write(payload))
      .catch((error) => {
        console.warn('[workspace] cache write failed:', error)
      })
    this.cacheWriteChain = writeJob
    await writeJob
  }

  async refresh(): Promise<WorkspaceSnapshot> {
    if (this.disposed) throw new ServiceError('APP_CLOSING', 'The app is closing.')
    if (!this.root || this.current.status === 'empty') return this.current
    if (this.refreshPromise) {
      this.refreshAgain = true
      await this.refreshPromise
      return this.current
    }
    const epoch = this.switchEpoch
    const task = (async () => {
      do {
        this.refreshAgain = false
        if (this.disposed || !this.root || epoch !== this.switchEpoch) break
        await this.performOpen(this.root, {
          quiet: true,
          seedEntries: new Map(this.entries)
        })
      } while (this.refreshAgain && !this.disposed && epoch === this.switchEpoch)
    })()
    this.refreshPromise = task
    try {
      await task
    } finally {
      if (this.refreshPromise === task) this.refreshPromise = null
    }
    return this.current
  }

  private async findEntry(workbookId: string): Promise<Entry> {
    const entry = this.entries.get(workbookId)
    if (!entry) {
      throw new ServiceError('WORKBOOK_NOT_FOUND', 'This workbook is no longer in the current folder. Refresh and try again.')
    }
    return entry
  }

  async getSheetWindow(request: SheetWindowRequest): Promise<SheetWindow> {
    if (!request || typeof request.workbookId !== 'string') {
      throw new ServiceError('BAD_REQUEST', 'The preview request was invalid.')
    }
    const entry = await this.findEntry(request.workbookId)
    if (entry.summary.state === 'indexing') {
      throw new ServiceError('SHEET_NOT_READY', 'This workbook is still being read. Please wait.')
    }
    if (entry.summary.state === 'error') {
      throw new ServiceError(
        'WORKBOOK_UNREADABLE',
        entry.summary.error?.message ?? 'This workbook could not be read.',
        entry.summary.error?.detail ?? null
      )
    }
    const sheet = entry.summary.sheets[request.sheetIndex]
    if (!sheet) {
      throw new ServiceError('SHEET_NOT_FOUND', 'This sheet no longer exists. It may have been changed. Refresh and try again.')
    }
    if (sheet.rowCount === 0 || sheet.colCount === 0) {
      return {
        cells: [],
        startRow: 1,
        startCol: 1,
        totalRows: 0,
        totalCols: 0
      }
    }

    const startRow = Math.max(1, Math.floor(Number(request.startRow) || 1))
    const startCol = Math.max(1, Math.floor(Number(request.startCol) || 1))
    const rowCount = Math.min(1000, Math.max(1, Math.floor(Number(request.rowCount) || 120)))
    const colCount = Math.min(200, Math.max(1, Math.floor(Number(request.colCount) || 40)))
    const generation = this.generation
    const revision = this.currentRevision

    let result: NativePreviewWindow
    try {
      result = await this.previewWorker.call<NativePreviewWindow>(
        'window',
        {
          path: entry.file.absolutePath,
          cacheKey: `${entry.file.id}:${entry.file.fingerprint}`,
          sheetIndex: request.sheetIndex,
          startRow,
          startCol,
          rowCount,
          colCount
        },
        120_000
      )
    } catch (error) {
      if (!this.isCurrent(generation, revision)) {
        throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
      }
      throw new ServiceError(
        'PREVIEW_FAILED',
        'This sheet could not be read. The file may have been changed or deleted. Refresh and try again.',
        errorText(error)
      )
    }
    if (!this.isCurrent(generation, revision)) {
      throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
    }
    return {
      cells: (result.cells ?? []).map((cell) => ({
        row: cell.row,
        col: cell.col,
        address: cell.address,
        text: cell.text,
        valueType: cell.valueType,
        formula: cell.formula ?? null,
        comment: cell.comment ?? null
      })),
      startRow: result.startRow,
      startCol: result.startCol,
      totalRows: result.totalRows,
      totalCols: result.totalCols
    }
  }

  /**
   * Filters the data rows of ONE sheet, for the in-sheet content search.
   * Row 1 is treated as the field-name row, matching the original viewer.
   * Only the first `maxCols` columns are scanned; callers display the same
   * column window so the reported counts always match what is on screen.
   */
  async filterSheet(request: SheetFilterRequest): Promise<SheetFilterResponse> {
    const started = performance.now()
    if (!request || typeof request.workbookId !== 'string') {
      throw new ServiceError('BAD_REQUEST', 'The sheet search request was invalid.')
    }
    const query = typeof request.query === 'string' ? request.query.trim() : ''
    const entry = await this.findEntry(request.workbookId)
    if (entry.summary.state === 'indexing') {
      throw new ServiceError('SHEET_NOT_READY', 'This workbook is still being read. Please wait.')
    }
    if (entry.summary.state === 'error') {
      throw new ServiceError(
        'WORKBOOK_UNREADABLE',
        entry.summary.error?.message ?? 'This workbook could not be read.',
        entry.summary.error?.detail ?? null
      )
    }
    const sheet = entry.summary.sheets[request.sheetIndex]
    if (!sheet) {
      throw new ServiceError('SHEET_NOT_FOUND', 'This sheet no longer exists. It may have been changed. Refresh and try again.')
    }
    if (query.length > MAX_QUERY_LENGTH) {
      throw new ServiceError('QUERY_TOO_LONG', `Search terms cannot exceed ${MAX_QUERY_LENGTH} characters.`)
    }

    const totalRows = Math.max(0, sheet.rowCount)
    const totalColumns = Math.max(0, sheet.colCount)
    const maxRows = Math.min(1_000, Math.max(1, Math.floor(Number(request.maxRows) || 500)))
    const maxCols = Math.min(200, Math.max(1, Math.floor(Number(request.maxCols) || 80)))
    const columnCount = Math.min(totalColumns, maxCols)
    if (!query || totalRows <= 1 || totalColumns === 0) {
      return {
        query,
        rows: [],
        matchedRows: 0,
        totalRows,
        columnCount,
        totalColumns,
        truncated: false,
        tookMs: Math.round(performance.now() - started)
      }
    }

    const generation = this.generation
    const revision = this.currentRevision
    let result: SheetFilterResponse
    try {
      result = await this.previewWorker.call<SheetFilterResponse>(
        'filter',
        {
          path: entry.file.absolutePath,
          cacheKey: `${entry.file.id}:${entry.file.fingerprint}`,
          sheetIndex: request.sheetIndex,
          query,
          rowCount: totalRows,
          colCount: totalColumns,
          maxRows,
          maxCols
        },
        120_000
      )
    } catch (error) {
      if (!this.isCurrent(generation, revision)) {
        throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
      }
      throw new ServiceError(
        'SHEET_SEARCH_FAILED',
        'This sheet could not be searched. The file may have been changed or deleted. Refresh and try again.',
        errorText(error)
      )
    }
    if (!this.isCurrent(generation, revision)) {
      throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
    }
    return {
      ...result,
      query,
      totalRows,
      columnCount,
      totalColumns,
      rows: result.rows ?? [],
      tookMs: Math.round(performance.now() - started)
    }
  }

  async search(request: SearchRequest): Promise<SearchResponse> {
    const started = performance.now()
    const query = typeof request?.query === 'string' ? request.query.trim() : ''
    const generation = this.generation
    const revision = this.currentRevision
    const indexComplete = this.current.index.state === 'ready'
    if (!query) {
      return {
        query: '',
        hits: [],
        total: 0,
        truncated: false,
        nextCursor: null,
        indexComplete,
        indexedDocs: 0,
        generation,
        tookMs: Math.round(performance.now() - started)
      }
    }
    if (query.length > MAX_QUERY_LENGTH) {
      throw new ServiceError('QUERY_TOO_LONG', `Search terms cannot exceed ${MAX_QUERY_LENGTH} characters.`)
    }

    let raw: NativeSearchResponse
    try {
      raw = await this.searchPool.search(query, MAX_SEARCH_HITS)
    } catch (error) {
      if (!this.isCurrent(generation, revision)) {
        throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
      }
      throw new ServiceError('SEARCH_FAILED', 'Search is unavailable. Please try again.', errorText(error))
    }
    if (!this.isCurrent(generation, revision)) {
      throw new ServiceError('STALE_SNAPSHOT', 'The workspace just changed. Please try again.')
    }

    const order = new Map(this.order.map((id, index) => [id, index]))
    const enriched: SearchHit[] = []
    for (const hit of raw.hits) {
      const entry = this.entries.get(hit.workbookId)
      const sheet = entry?.summary.sheets[hit.sheetIndex]
      if (!entry || !sheet) continue
      enriched.push({
        workbookId: hit.workbookId,
        workbookName: entry.summary.name,
        relativePath: entry.summary.relativePath,
        sheetIndex: hit.sheetIndex,
        sheetName: sheet.name,
        row: hit.row,
        col: hit.col,
        address: cellAddress(hit.row, hit.col),
        field: hit.field === 'formula' ? 'formula' : 'value',
        before: hit.before,
        matched: hit.matched,
        after: hit.after
      })
    }
    enriched.sort((a, b) => {
      return (
        (order.get(a.workbookId) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(b.workbookId) ?? Number.MAX_SAFE_INTEGER) ||
        a.sheetIndex - b.sheetIndex ||
        a.row - b.row ||
        a.col - b.col ||
        (a.field === 'value' ? 0 : 1) - (b.field === 'value' ? 0 : 1)
      )
    })

    const cursor = Math.min(
      Math.max(0, Math.floor(Number(request.cursor) || 0)),
      Math.max(enriched.length, 0)
    )
    const limit = Math.min(200, Math.max(1, Math.floor(Number(request.limit) || 60)))
    const page = enriched.slice(cursor, cursor + limit)
    const nextCursor = cursor + page.length < enriched.length ? cursor + page.length : null
    const total = Math.max(raw.total, enriched.length)

    return {
      query,
      hits: page,
      total,
      truncated: raw.truncated || total > enriched.length,
      nextCursor,
      indexComplete,
      indexedDocs: this.current.index.docs,
      generation,
      tookMs: Math.round(performance.now() - started)
    }
  }

  async revealPath(workbookId: string): Promise<string> {
    const entry = await this.findEntry(workbookId)
    try {
      await access(entry.file.absolutePath)
    } catch {
      throw new ServiceError('WORKBOOK_NOT_FOUND', 'This workbook is no longer in the current folder. Refresh and try again.')
    }
    return entry.file.absolutePath
  }

  async getNativeVersion(): Promise<string> {
    try {
      return await this.parserPool.call<string>('nativeVersion', {}, 5_000)
    } catch {
      return 'unavailable'
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) return
    this.disposed = true
    this.stopWatcher()
    this.clearWatchTimer()
    this.clearCacheTimer()
    this.clearEmitTimer()
    try {
      await this.flushCache()
    } catch {
      // Cache is an optimization; shutdown should never fail because of it.
    }
    this.indexSchedulerEpoch += 1
    this.indexQueues = []
    this.indexPumps = []
    this.parserPool.dispose()
    this.searchPool.dispose()
    this.previewWorker.dispose()
    await this.cacheWriteChain.catch(() => undefined)
  }
}
