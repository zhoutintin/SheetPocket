import { useCallback, useEffect, useRef, useState } from 'react'
import { FolderOpen, LoaderCircle, RefreshCw, TriangleAlert } from 'lucide-react'
import type { Locale, Theme } from '@shared/prefs'
import type {
  SearchHit,
  VcsDetection,
  VcsKind,
  VcsProgressEvent,
  VcsTarget,
  WorkspaceSnapshot
} from '@shared/types'
import { TopBar } from './components/TopBar'
import { Sidebar } from './components/Sidebar'
import { WorkbookPane } from './components/WorkbookPane'
import { Welcome } from './components/Welcome'
import { VcsDialogs, NoticeDialog } from './components/Dialogs'
import { SettingsPanel } from './components/SettingsPanel'
import { Toast } from './components/Toast'
import { BrandMark } from './components/BrandMark'
import { formatNumber } from './format'
import { useDebouncedValue } from './hooks'
import { applyDocumentLocale, setLocale, useI18n } from './i18n'
import { cachePreferences, getTheme, setThemeState } from './theme'
import {
  EMPTY_SEARCH,
  type NoticeState,
  type PaneView,
  type SearchViewState,
  type ToastState,
  type VcsDialogState
} from './types'

const api = window.sheetpocket

function preferSnapshot(
  previous: WorkspaceSnapshot | null,
  next: WorkspaceSnapshot
): WorkspaceSnapshot {
  if (!previous) return next
  if (next.generation !== previous.generation) {
    return next.generation > previous.generation ? next : previous
  }
  if (next.index.completed !== previous.index.completed) {
    return next.index.completed > previous.index.completed ? next : previous
  }
  const statusScore = (status: WorkspaceSnapshot['status']): number =>
    status === 'scanning' ? 0 : status === 'ready' ? 2 : 1
  return statusScore(next.status) >= statusScore(previous.status) ? next : previous
}

export default function App(): React.JSX.Element {
  const { t, localize, locale } = useI18n()
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null)
  const [booted, setBooted] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [view, setView] = useState<PaneView>({ mode: 'overview' })
  const [searchInput, setSearchInput] = useState('')
  const [searchState, setSearchState] = useState<SearchViewState>(EMPTY_SEARCH)
  const [searchNonce, setSearchNonce] = useState(0)
  const [sheetFilter, setSheetFilter] = useState('')
  const [detection, setDetection] = useState<VcsDetection | null>(null)
  const [vcsDialog, setVcsDialog] = useState<VcsDialogState | null>(null)
  const [notice, setNotice] = useState<NoticeState | null>(null)
  const [toast, setToast] = useState<ToastState | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const sheetFilterRef = useRef<HTMLInputElement>(null)
  const lastRootRef = useRef<string | null>(null)
  const seedNonceRef = useRef(0)
  const toastTimerRef = useRef<number | null>(null)
  const toastIdRef = useRef(0)
  const hasActiveUpdate = vcsDialog?.type === 'running'
  const platform = navigator.userAgent.includes('Windows') ? 'win' : 'other'

  const showToast = useCallback(
    (message: string, tone: ToastState['tone'] = 'success', durationMs = 4600) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
      const id = ++toastIdRef.current
      setToast({ id, message, tone })
      toastTimerRef.current = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current))
        toastTimerRef.current = null
      }, durationMs)
    },
    []
  )

  const handleVcsProgress = useCallback((event: VcsProgressEvent) => {
    setVcsDialog((previous) => {
      if (!previous || previous.type !== 'running' || previous.kind !== event.kind) return previous
      const last = previous.logs[previous.logs.length - 1]
      if (last && last.phase === event.phase && last.message === event.message) return previous
      return {
        ...previous,
        logs: [...previous.logs, { phase: event.phase, message: event.message }],
        cancellable:
          event.phase === 'preflight' ||
          event.phase === 'fetching' ||
          event.phase === 'comparing'
      }
    })
  }, [])

  useEffect(() => {
    let active = true
    const offState = api.workspace.onState((next) => {
      if (active) setSnapshot((previous) => preferSnapshot(previous, next))
    })
    const offDetection = api.vcs.onDetection((next) => {
      if (active) setDetection(next)
    })
    const offProgress = api.vcs.onProgress(handleVcsProgress)

    void (async () => {
      try {
        const prefs = await api.settings.get()
        if (active && prefs.ok) {
          setThemeState(prefs.data.theme)
          setLocale(prefs.data.locale)
          applyDocumentLocale(prefs.data.locale)
          cachePreferences(prefs.data.theme, prefs.data.locale)
        }
        const restored = await api.workspace.restore()
        if (!active) return
        if (restored.ok) {
          setSnapshot((previous) => preferSnapshot(previous, restored.data))
        } else {
          setNotice({
            title: t('couldNotReopen'),
            message: restored.error.message,
            detail: restored.error.detail,
            tone: 'warning'
          })
        }
        setBooted(true)
      } catch (error) {
        if (!active) return
        setBooted(true)
        setNotice({
          title: t('couldNotReopen'),
          message: t('startFailed'),
          detail: error instanceof Error ? error.message : String(error),
          tone: 'warning'
        })
      }
    })()

    return () => {
      active = false
      offState()
      offDetection()
      offProgress()
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current)
    }
  }, [handleVcsProgress])

  useEffect(() => {
    if (!snapshot) return
    if (lastRootRef.current === null) {
      lastRootRef.current = snapshot.root
      return
    }
    if (lastRootRef.current !== snapshot.root) {
      lastRootRef.current = snapshot.root
      setSearchInput('')
      setSheetFilter('')
      setSearchState(EMPTY_SEARCH)
      setSelectedId(null)
      setView({ mode: 'overview' })
      setVcsDialog(null)
      setNotice(null)
      setDetection(null)
    }
  }, [snapshot])

  useEffect(() => {
    const root = snapshot?.root ?? ''
    if (!root) {
      setDetection(null)
      return
    }
    let active = true
    void api.vcs
      .detect()
      .then((result) => {
        if (active && result.ok) setDetection(result.data)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [snapshot?.root])

  useEffect(() => {
    if (!snapshot || snapshot.status !== 'ready') return
    const exists =
      selectedId !== null && snapshot.workbooks.some((workbook) => workbook.id === selectedId)
    if (exists) return
    const next =
      snapshot.workbooks.find((workbook) => workbook.state === 'ready') ??
      snapshot.workbooks.find((workbook) => workbook.state === 'indexing') ??
      snapshot.workbooks[0] ??
      null
    if (next) {
      setSelectedId(next.id)
      setView({ mode: 'overview' })
    } else if (selectedId !== null) {
      setSelectedId(null)
    }
  }, [snapshot, selectedId])

  const selectedWorkbook = snapshot?.workbooks.find((workbook) => workbook.id === selectedId) ?? null

  useEffect(() => {
    if (
      !selectedWorkbook ||
      selectedWorkbook.state !== 'ready' ||
      view.mode !== 'sheet'
    ) {
      return
    }
    if (!selectedWorkbook.sheets[view.sheetIndex]) {
      setView({ mode: 'overview' })
    }
  }, [selectedWorkbook, view])

  const trimmedInput = searchInput.trim()
  const debouncedInput = useDebouncedValue(trimmedInput, 160)
  const activeQuery = trimmedInput && trimmedInput === debouncedInput ? trimmedInput : ''
  const searchMode = trimmedInput.length > 0

  useEffect(() => {
    if (!activeQuery) return
    if (!snapshot || snapshot.status !== 'ready' || snapshot.stats.totalWorkbooks === 0) return
    let cancelled = false
    const query = activeQuery
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setSearchState((previous) =>
        previous.query === query
          ? { ...previous, phase: 'loading', error: null, loadingMore: false }
          : { ...EMPTY_SEARCH, query, phase: 'loading' }
      )
      void api.search
        .query({ query, limit: 50 })
        .then((result) => {
          if (cancelled) return
          if (!result.ok) {
            if (result.error.code === 'STALE_SNAPSHOT') return
            setSearchState((previous) =>
              previous.query === query
                ? { ...previous, phase: 'error', error: result.error, loadingMore: false }
                : previous
            )
            return
          }
          const data = result.data
          setSearchState((previous) => {
            if (previous.query !== query) return previous
            return {
              ...previous,
              phase: 'ready',
              hits: data.hits,
              total: data.total,
              truncated: data.truncated,
              nextCursor: data.nextCursor,
              indexComplete: data.indexComplete,
              generation: data.generation,
              error: null,
              loadingMore: false
            }
          })
        })
        .catch((reason: unknown) => {
          if (cancelled) return
          setSearchState((previous) =>
            previous.query === query
              ? {
                  ...previous,
                  phase: 'error',
                  loadingMore: false,
                  error: {
                    code: 'SEARCH_FAILED',
                    message: t('searchUnavailableRetry'),
                    detail: reason instanceof Error ? reason.message : String(reason)
                  }
                }
              : previous
          )
        })
    }, 120)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    activeQuery,
    snapshot?.generation,
    snapshot?.index.completed,
    snapshot?.index.state,
    snapshot?.status,
    snapshot?.stats.totalWorkbooks,
    searchNonce
  ])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'p') {
        // Only the workspace screen owns this shortcut (the top-bar search
        // field is always mounted there). Prevent the browser's print default
        // even when the tree filter is hidden by an active global search.
        if (!searchInputRef.current) return
        event.preventDefault()
        if (document.querySelector('dialog[open]')) return
        const input = sheetFilterRef.current
        if (input && !input.disabled) {
          input.focus()
          input.select()
        }
        return
      }
      if (key !== 'k') return
      event.preventDefault()
      if (document.querySelector('dialog[open]')) return
      const input = searchInputRef.current
      if (input && !input.disabled) {
        input.focus()
        input.select()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function handleSearchChange(value: string): void {
    setSearchInput(value)
    const query = value.trim()
    if (!query) {
      setSearchState((previous) =>
        previous.phase === 'idle' && previous.query === '' ? previous : EMPTY_SEARCH
      )
      return
    }
    setSearchState((previous) =>
      previous.query === query ? previous : { ...EMPTY_SEARCH, query, phase: 'loading' }
    )
  }

  async function handleLoadMore(): Promise<void> {
    if (searchState.loadingMore || searchState.nextCursor === null || !searchState.query) return
    const query = searchState.query
    const cursor = searchState.nextCursor
    setSearchState((previous) => ({ ...previous, loadingMore: true }))
    const result = await api.search.query({ query, cursor, limit: 50 })
    if (!result.ok) {
      setSearchState((previous) => ({ ...previous, loadingMore: false }))
      showToast(localize(result.error.message), 'error')
      return
    }
    setSearchState((previous) => {
      if (previous.query !== query) return previous
      const existing = new Set(
        previous.hits.map(
          (hit) =>
            `${hit.workbookId}:${hit.sheetIndex}:${hit.row}:${hit.col}:${hit.field}`
        )
      )
      const additions = result.data.hits.filter(
        (hit) =>
          !existing.has(
            `${hit.workbookId}:${hit.sheetIndex}:${hit.row}:${hit.col}:${hit.field}`
          )
      )
      return {
        ...previous,
        hits: [...previous.hits, ...additions],
        total: result.data.total,
        truncated: result.data.truncated,
        nextCursor: result.data.nextCursor,
        indexComplete: result.data.indexComplete,
        generation: result.data.generation,
        loadingMore: false
      }
    })
  }

  async function handleChoose(): Promise<void> {
    if (hasActiveUpdate) return
    const result = await api.workspace.choose()
    if (!result.ok) {
      showToast(localize(result.error.message), 'error')
    }
  }

  async function handleRefresh(): Promise<void> {
    if (refreshing) return
    setRefreshing(true)
    try {
      const result = await api.workspace.refresh()
      if (!result.ok) showToast(localize(result.error.message), 'error')
    } catch (error) {
      showToast(error instanceof Error ? error.message : t('refreshDidNotFinish'), 'error')
    } finally {
      setRefreshing(false)
    }
  }

  async function handleRevealWorkbook(workbookId: string): Promise<void> {
    const result = await api.workbook.reveal(workbookId)
    if (!result.ok) showToast(localize(result.error.message), 'error')
  }

  function handleSelectWorkbook(id: string): void {
    setSelectedId(id)
    setView({ mode: 'overview' })
  }

  function handleOpenSheet(sheetIndex: number): void {
    const sheet = selectedWorkbook?.sheets[sheetIndex]
    if (!sheet) return
    setView({
      mode: 'sheet',
      sheetIndex,
      seedRow: Math.max(2, sheet.firstRow || 2),
      seedCol: Math.max(1, sheet.firstCol || 1),
      seedNonce: ++seedNonceRef.current,
      jump: null
    })
  }

  function handleOpenTreeSheet(workbookId: string, sheetIndex: number): void {
    const workbook = snapshot?.workbooks.find((entry) => entry.id === workbookId)
    const sheet = workbook?.state === 'ready' ? workbook.sheets[sheetIndex] : undefined
    if (!workbook || !sheet) return
    const nonce = ++seedNonceRef.current
    setSelectedId(workbookId)
    setView({
      mode: 'sheet',
      sheetIndex,
      seedRow: Math.max(2, sheet.firstRow || 2),
      seedCol: Math.max(1, sheet.firstCol || 1),
      seedNonce: nonce,
      jump: null
    })
  }

  function handleOpenHit(hit: SearchHit): void {
    if (!snapshot?.workbooks.some((workbook) => workbook.id === hit.workbookId)) {
      showToast(t('resultOutOfDate'), 'info')
      setSearchNonce((value) => value + 1)
      return
    }
    const nonce = ++seedNonceRef.current
    setSelectedId(hit.workbookId)
    setView({
      mode: 'sheet',
      sheetIndex: hit.sheetIndex,
      seedRow: Math.max(2, hit.row - 4),
      seedCol: Math.max(1, hit.col - 6),
      seedNonce: nonce,
      jump: { row: hit.row, col: hit.col, nonce }
    })
  }

  function handleShowIssues(): void {
    if (!snapshot) return
    const failed = snapshot.workbooks.filter((workbook) => workbook.state === 'error')
    const lines = [
      ...snapshot.issues.map((issue) =>
        issue.path ? `${localize(issue.message)} (${issue.path})` : localize(issue.message)
      ),
      ...failed.map(
        (workbook) => `${workbook.name}: ${localize(workbook.error?.message) || t('unreadable')}`
      )
    ]
    const technical = [
      ...snapshot.issues.map((issue) => issue.detail).filter(Boolean),
      ...failed.map((workbook) => workbook.error?.detail).filter(Boolean)
    ].join('\n\n')
    setNotice({
      title: t('folderNotices'),
      message:
        lines.length === 1
          ? t('skippedItems', { count: formatNumber(lines.length) })
          : t('skippedItemsPlural', { count: formatNumber(lines.length) }),
      lines: lines.slice(0, 20),
      detail: technical || null,
      tone: 'warning'
    })
  }

  async function ensureDetection(): Promise<VcsDetection | null> {
    if (detection) return detection
    const result = await api.vcs.detect()
    if (!result.ok) {
      setNotice({
        title: t('couldNotDetect'),
        message: localize(result.error.message),
        detail: result.error.detail,
        tone: 'warning'
      })
      return null
    }
    setDetection(result.data)
    return result.data
  }

  async function handleUpdateClick(): Promise<void> {
    if (hasActiveUpdate) return
    const detected = await ensureDetection()
    if (!detected) return
    const targets = detected.targets
    if (targets.length === 0) {
      if (detected.problems.length > 0) {
        setNotice({
          title: t('updateUnavailable'),
          message: t('detectFailed'),
          lines: detected.problems.map((problem) => localize(problem.message)),
          detail: detected.problems.map((problem) => problem.detail).filter(Boolean).join('\n\n'),
          tone: 'warning'
        })
      } else {
        setNotice({
          title: t('notVcsWorkspace'),
          message: t('notVcsLead'),
          detail: detected.runtimes.git.available ? null : t('gitNotInstalled'),
          tone: 'info'
        })
      }
      return
    }
    if (targets.length === 1) {
      handleChooseTarget(targets[0]!)
      return
    }
    setVcsDialog({ type: 'choice', targets })
  }

  function handleChooseTarget(target: VcsTarget): void {
    if (target.state === 'blocked') {
      setVcsDialog(null)
      setNotice({
        title: t('updateNotAvailableYet'),
        message: localize(target.blockedReason) || t('conditionsNotMet'),
        detail: target.blockedDetail,
        tone: 'warning'
      })
      return
    }
    void startUpdate(target.kind, false)
  }

  async function startUpdate(kind: VcsKind, confirmed: boolean): Promise<void> {
    setToast(null)
    setVcsDialog({
      type: 'running',
      kind,
      logs: [{ phase: 'preflight', message: t('checkingWorkspace') }],
      cancellable: true,
      cancelling: false
    })
    let result
    try {
      const response = await api.vcs.update({ kind, confirmed })
      if (!response.ok) {
        setVcsDialog(null)
        setNotice({
          title: t('updateCouldNotStart'),
          message: localize(response.error.message),
          detail: response.error.detail,
          tone: 'warning'
        })
        return
      }
      result = response.data
    } catch (error) {
      setVcsDialog(null)
      setNotice({
        title: t('updateCouldNotStart'),
        message: t('updateServiceFailed'),
        detail: error instanceof Error ? error.message : String(error),
        tone: 'warning'
      })
      return
    }

    if (result.code === 'needs-confirmation') {
      setVcsDialog({ type: 'confirm', kind, result })
      return
    }
    if (result.ok) {
      setVcsDialog(null)
      showToast(localize(result.message), result.code === 'ahead' ? 'info' : 'success', 5200)
      return
    }
    if (result.code === 'cancelled' || result.code === 'busy') {
      setVcsDialog(null)
      showToast(localize(result.message), result.code === 'busy' ? 'info' : 'info', 4200)
      return
    }
    setVcsDialog({ type: 'result', kind, result })
  }

  async function handleCancelUpdate(): Promise<void> {
    setVcsDialog((previous) =>
      previous?.type === 'running' ? { ...previous, cancelling: true } : previous
    )
    const result = await api.vcs.cancel()
    if (!result.ok || !result.data) {
      setVcsDialog((previous) =>
        previous?.type === 'running'
          ? { ...previous, cancelling: false, cancellable: false }
          : previous
      )
      showToast(t('cannotStopUpdate'), 'info')
    }
  }

  const persistPreferences = useCallback(async (nextTheme: Theme, nextLocale: Locale) => {
    setThemeState(nextTheme)
    setLocale(nextLocale)
    applyDocumentLocale(nextLocale)
    cachePreferences(nextTheme, nextLocale)
    window.requestAnimationFrame(() => {
      void api.settings.set({ theme: nextTheme, locale: nextLocale }).catch(() => undefined)
    })
  }, [])

  const showSearch = snapshot?.status === 'ready'
  const showWorkspace = snapshot?.status === 'ready'
  const searchEnabled = showSearch && (snapshot?.stats.totalWorkbooks ?? 0) > 0

  return (
    <div className="app-shell" data-platform={platform}>
      <TopBar
        snapshot={snapshot}
        detection={detection}
        searchValue={searchInput}
        onSearchChange={handleSearchChange}
        searchInputRef={searchInputRef}
        searchEnabled={searchEnabled}
        showSearch={showSearch}
        showUpdate={showWorkspace}
        onUpdate={() => void handleUpdateClick()}
        settingsOpen={settingsOpen}
        onToggleSettings={() => setSettingsOpen((open) => !open)}
      />
      {settingsOpen && (
        <SettingsPanel
          locale={locale}
          onThemeChange={(next) => void persistPreferences(next, locale)}
          onLocaleChange={(next) => void persistPreferences(getTheme(), next)}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {!booted ? (
        <main className="boot-screen" aria-busy="true">
          <BrandMark size={58} />
          <span className="boot-status">
            <LoaderCircle size={17} className="spin" aria-hidden="true" />
            {t('preparing')}
          </span>
        </main>
      ) : !snapshot || snapshot.status === 'empty' ? (
        <Welcome onChoose={() => void handleChoose()} />
      ) : snapshot.status === 'scanning' ? (
        <main className="state-screen" aria-busy="true">
          <div className="state-card">
            <span className="empty-icon empty-icon-large">
              <LoaderCircle size={26} className="spin" aria-hidden="true" />
            </span>
            <h1>{t('scanning', { name: snapshot.name || t('folder') })}</h1>
            <p>{t('scanningLead')}</p>
            <div className="dialog-path state-path">
              <span title={snapshot.root}>{snapshot.root}</span>
            </div>
          </div>
        </main>
      ) : snapshot.status === 'error' ? (
        <main className="state-screen">
          <div className="state-card">
            <span className="empty-icon empty-icon-large empty-icon-warning">
              <TriangleAlert size={27} aria-hidden="true" />
            </span>
            <h1>{t('folderError')}</h1>
            <p>{localize(snapshot.fatalError?.message) || t('folderInaccessible')}</p>
            <div className="dialog-path state-path">
              <span title={snapshot.root}>{snapshot.root}</span>
            </div>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleChoose()}
              >
                <FolderOpen size={15} aria-hidden="true" />
                {t('chooseAnother')}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleRefresh()}
                disabled={refreshing}
              >
                <RefreshCw
                  size={14}
                  className={refreshing ? 'spin' : undefined}
                  aria-hidden="true"
                />
                {t('tryAgain')}
              </button>
            </div>
          </div>
        </main>
      ) : (
        <div className="workspace-layout">
          <Sidebar
            snapshot={snapshot}
            selectedId={selectedId}
            activeSheetIndex={view.mode === 'sheet' ? view.sheetIndex : null}
            onSelectWorkbook={handleSelectWorkbook}
            onOpenSheet={handleOpenTreeSheet}
            onChoose={() => void handleChoose()}
            onRefresh={() => void handleRefresh()}
            refreshing={refreshing}
            searchMode={searchMode}
            searchQuery={trimmedInput}
            search={searchState}
            onOpenHit={handleOpenHit}
            onLoadMore={() => void handleLoadMore()}
            onRetrySearch={() => setSearchNonce((value) => value + 1)}
            onShowIssues={handleShowIssues}
            filter={sheetFilter}
            onFilterChange={setSheetFilter}
            filterInputRef={sheetFilterRef}
          />
          <WorkbookPane
            workbook={selectedWorkbook}
            emptyFolder={snapshot.workbooks.length === 0}
            view={view}
            onViewChange={setView}
            onOpenSheet={handleOpenSheet}
            onRevealWorkbook={(workbookId) => void handleRevealWorkbook(workbookId)}
            onChooseFolder={() => void handleChoose()}
            onRefresh={() => void handleRefresh()}
            refreshing={refreshing}
          />
        </div>
      )}

      {vcsDialog && (
        <VcsDialogs
          state={vcsDialog}
          onClose={() => setVcsDialog(null)}
          onChooseTarget={handleChooseTarget}
          onConfirmScope={(kind) => void startUpdate(kind, true)}
          onCancelUpdate={() => void handleCancelUpdate()}
        />
      )}
      {notice && <NoticeDialog notice={notice} onClose={() => setNotice(null)} />}
      {toast && <Toast toast={toast} onDismiss={() => setToast(null)} />}
    </div>
  )
}
