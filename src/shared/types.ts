export type SheetVisibility = 'visible' | 'hidden' | 'veryHidden'
export type SheetKind = 'worksheet' | 'chartsheet' | 'unknown'

export interface UserIssue {
  code: string
  message: string
  detail?: string | null
  path?: string | null
}

export interface SheetSummary {
  index: number
  name: string
  visibility: SheetVisibility
  kind: SheetKind
  rowCount: number
  colCount: number
  firstRow: number
  firstCol: number
  preview: string | null
}

export type WorkbookState = 'indexing' | 'ready' | 'error'

export interface WorkbookSummary {
  id: string
  name: string
  relativePath: string
  directory: string
  size: number
  mtimeMs: number
  state: WorkbookState
  sheets: SheetSummary[]
  error: UserIssue | null
}

export interface WorkspaceStats {
  totalWorkbooks: number
  totalSheets: number
  readyWorkbooks: number
  indexingWorkbooks: number
  failedWorkbooks: number
  skippedDirectories: number
}

export type IndexState = 'idle' | 'building' | 'ready'

export interface IndexProgress {
  state: IndexState
  completed: number
  total: number
  docs: number
}

export type WorkspaceStatus = 'empty' | 'scanning' | 'ready' | 'error'
export type WatcherState = 'off' | 'watching' | 'degraded'

export interface WorkspaceSnapshot {
  root: string
  name: string
  status: WorkspaceStatus
  generation: number
  scannedAt: number | null
  workbooks: WorkbookSummary[]
  stats: WorkspaceStats
  index: IndexProgress
  issues: UserIssue[]
  watcher: WatcherState
  fatalError: UserIssue | null
}

export type CellValueType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'duration'
  | 'error'
  | 'formula'
  | 'empty'

export interface SheetCell {
  row: number
  col: number
  address: string
  text: string
  valueType: CellValueType
  formula: string | null
  comment?: string | null
}

export interface SheetWindow {
  cells: SheetCell[]
  startRow: number
  startCol: number
  totalRows: number
  totalCols: number
}

export interface SheetWindowRequest {
  workbookId: string
  sheetIndex: number
  startRow: number
  startCol: number
  rowCount: number
  colCount: number
}

export interface SheetFilterRequest {
  workbookId: string
  sheetIndex: number
  query: string
  maxRows?: number
  maxCols?: number
}

export interface SheetFilterRow {
  row: number
  cells: SheetCell[]
}

export interface SheetFilterResponse {
  query: string
  rows: SheetFilterRow[]
  matchedRows: number
  totalRows: number
  columnCount: number
  totalColumns: number
  truncated: boolean
  tookMs: number
}

export interface SearchSnippet {
  before: string
  matched: string
  after: string
}

export interface SearchHit extends SearchSnippet {
  workbookId: string
  workbookName: string
  relativePath: string
  sheetIndex: number
  sheetName: string
  row: number
  col: number
  address: string
  field: 'value' | 'formula'
}

export interface SearchRequest {
  query: string
  cursor?: number
  limit?: number
}

export interface SearchResponse {
  query: string
  hits: SearchHit[]
  total: number
  truncated: boolean
  nextCursor: number | null
  indexComplete: boolean
  indexedDocs: number
  generation: number
  tookMs: number
}

export interface PersistedCacheEntry {
  fingerprint: string
  summary: WorkbookSummary
  docs?: NativeSearchDoc[]
  docCount?: number
}

export interface WorkspaceCacheFile {
  version: number
  parserVersion: string
  root: string
  savedAt: number
  entries: PersistedCacheEntry[]
}

// Shapes produced by the Rust addon. These are deliberately kept close to the
// N-API objects so the worker bridge stays tiny and auditable.
export interface NativeSearchDoc {
  sheetIndex: number
  row: number
  col: number
  field: 'value' | 'formula'
  text: string
}

export interface NativeParsedWorkbook {
  sheets: SheetSummary[]
  docs: NativeSearchDoc[]
}

export interface NativeCachedParse {
  sheets: SheetSummary[]
  docCount: number
  docs?: NativeSearchDoc[]
}

export interface NativeSearchHit {
  workbookId: string
  sheetIndex: number
  row: number
  col: number
  field: 'value' | 'formula'
  before: string
  matched: string
  after: string
}

export interface NativeSearchResponse {
  query: string
  hits: NativeSearchHit[]
  total: number
  truncated: boolean
  indexedDocs: number
  indexedWorkbooks: number
}

export interface NativePreviewWindow {
  cells: SheetCell[]
  startRow: number
  startCol: number
  totalRows: number
  totalCols: number
}

export type VcsKind = 'git' | 'svn'

export interface VcsRuntimeInfo {
  available: boolean
  path: string | null
  version: string | null
}

export interface VcsTarget {
  kind: VcsKind
  repoRoot: string
  branch: string | null
  upstream: string | null
  state: 'ready' | 'blocked'
  blockedReason: string | null
  blockedDetail: string | null
  needsScopeConfirmation: boolean
}

export interface VcsProblem {
  kind: VcsKind
  message: string
  detail?: string | null
}

export interface VcsDetection {
  targets: VcsTarget[]
  problems: VcsProblem[]
  runtimes: Record<VcsKind, VcsRuntimeInfo>
  checkedAt: number
}

export type VcsUpdateCode =
  | 'updated'
  | 'up-to-date'
  | 'ahead'
  | 'needs-confirmation'
  | 'blocked'
  | 'diverged'
  | 'conflict'
  | 'failed'
  | 'cancelled'
  | 'busy'

export interface VcsUpdateResult {
  ok: boolean
  code: VcsUpdateCode
  kind: VcsKind
  message: string
  detail: string | null
  repoRoot: string | null
  branch: string | null
  upstream: string | null
  filesChanged: number | null
  commitsBehind: number | null
  commitsAhead: number | null
  conflicts: string[]
}

export interface VcsUpdateRequest {
  kind: VcsKind
  confirmed?: boolean
}

export interface VcsProgressEvent {
  runId: string
  kind: VcsKind
  phase: 'preflight' | 'fetching' | 'comparing' | 'updating' | 'conflicts' | 'refreshing' | 'done'
  message: string
}

export interface AppInfo {
  version: string
  platform: string
  nativeVersion: string
  userDataPath: string
}

export type { AppPreferences, Locale, Theme } from './prefs'

export interface AppError {
  code: string
  message: string
  detail?: string | null
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AppError }

export interface SheetPocketApi {
  workspace: {
    choose(): Promise<ApiResult<WorkspaceSnapshot | null>>
    restore(): Promise<ApiResult<WorkspaceSnapshot>>
    refresh(): Promise<ApiResult<WorkspaceSnapshot>>
    onState(callback: (snapshot: WorkspaceSnapshot) => void): () => void
  }
  workbook: {
    reveal(workbookId: string): Promise<ApiResult<null>>
  }
  sheet: {
    window(request: SheetWindowRequest): Promise<ApiResult<SheetWindow>>
    filter(request: SheetFilterRequest): Promise<ApiResult<SheetFilterResponse>>
  }
  search: {
    query(request: SearchRequest): Promise<ApiResult<SearchResponse>>
  }
  vcs: {
    detect(): Promise<ApiResult<VcsDetection>>
    update(request: VcsUpdateRequest): Promise<ApiResult<VcsUpdateResult>>
    cancel(): Promise<ApiResult<boolean>>
    onProgress(callback: (event: VcsProgressEvent) => void): () => void
    onDetection(callback: (detection: VcsDetection) => void): () => void
  }
  app: {
    info(): Promise<ApiResult<AppInfo>>
  }
  settings: {
    get(): Promise<ApiResult<import('./prefs').AppPreferences>>
    set(patch: Partial<import('./prefs').AppPreferences>): Promise<ApiResult<import('./prefs').AppPreferences>>
  }
}

export const EMPTY_SNAPSHOT: WorkspaceSnapshot = {
  root: '',
  name: '',
  status: 'empty',
  generation: 0,
  scannedAt: null,
  workbooks: [],
  stats: {
    totalWorkbooks: 0,
    totalSheets: 0,
    readyWorkbooks: 0,
    indexingWorkbooks: 0,
    failedWorkbooks: 0,
    skippedDirectories: 0
  },
  index: { state: 'idle', completed: 0, total: 0, docs: 0 },
  issues: [],
  watcher: 'off',
  fatalError: null
}
