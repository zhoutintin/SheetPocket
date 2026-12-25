// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Sidebar } from '../../src/renderer/src/components/Sidebar'
import { EMPTY_SEARCH } from '../../src/renderer/src/types'
import {
  EMPTY_SNAPSHOT,
  type SearchHit,
  type SheetSummary,
  type WorkbookSummary,
  type WorkspaceSnapshot
} from '../../src/shared/types'

afterEach(cleanup)

beforeAll(() => {
  // jsdom has no layout engine: give the virtualised tree a viewport and a
  // ResizeObserver so its rows are actually rendered for assertions.
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    value: 600
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    value: 300
  })
  class ResizeObserverStub {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element): void {
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver)
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  Object.defineProperty(window, 'ResizeObserver', {
    configurable: true,
    writable: true,
    value: ResizeObserverStub
  })
})

const hit: SearchHit = {
  workbookId: 'wb_1',
  workbookName: '季度经营.xlsx',
  relativePath: '地区/季度经营.xlsx',
  sheetIndex: 0,
  sheetName: '销售概览',
  row: 3,
  col: 3,
  address: 'C3',
  field: 'value',
  before: '',
  matched: '蓝鲸',
  after: '计划'
}

const snapshot: WorkspaceSnapshot = {
  ...EMPTY_SNAPSHOT,
  root: 'D:\\工作表',
  name: '工作表',
  status: 'ready',
  scannedAt: 1,
  stats: {
    ...EMPTY_SNAPSHOT.stats,
    totalWorkbooks: 1,
    totalSheets: 1,
    readyWorkbooks: 1
  }
}

function sheet(index: number, name: string): SheetSummary {
  return {
    index,
    name,
    visibility: 'visible',
    kind: 'worksheet',
    rowCount: 4,
    colCount: 3,
    firstRow: 1,
    firstCol: 1,
    preview: null
  }
}

const treeWorkbooks: WorkbookSummary[] = [
  {
    id: 'wb_1',
    name: '季度经营.xlsx',
    relativePath: '季度经营.xlsx',
    directory: '',
    size: 19321,
    mtimeMs: 1,
    state: 'ready',
    sheets: [
      sheet(0, '销售概览'),
      sheet(1, '隐藏明细'),
      sheet(2, '内部数据'),
      sheet(3, '空白')
    ],
    error: null
  },
  {
    id: 'wb_2',
    name: '华东.xlsx',
    relativePath: '地区/华东.xlsx',
    directory: '地区',
    size: 1000,
    mtimeMs: 1,
    state: 'ready',
    sheets: [sheet(0, '销售明细')],
    error: null
  }
]

const treeSnapshot: WorkspaceSnapshot = {
  ...snapshot,
  workbooks: treeWorkbooks,
  stats: {
    ...snapshot.stats,
    totalWorkbooks: 2,
    totalSheets: 5,
    readyWorkbooks: 2
  }
}

type SidebarProps = React.ComponentProps<typeof Sidebar>

const baseProps: SidebarProps = {
  snapshot,
  selectedId: null,
  activeSheetIndex: null,
  onSelectWorkbook: () => undefined,
  onOpenSheet: () => undefined,
  onChoose: () => undefined,
  onRefresh: () => undefined,
  refreshing: false,
  searchMode: false,
  searchQuery: '',
  search: EMPTY_SEARCH,
  onOpenHit: () => undefined,
  onLoadMore: () => undefined,
  onRetrySearch: () => undefined,
  onShowIssues: () => undefined,
  filter: '',
  onFilterChange: () => undefined,
  filterInputRef: { current: null }
}

function renderSidebar(overrides: Partial<SidebarProps> = {}): ReturnType<typeof render> {
  return render(<Sidebar {...baseProps} {...overrides} />)
}

describe('Sidebar search results', () => {
  it('renders grouped hit metadata, highlights the matched text and opens the hit', async () => {
    const onOpenHit = vi.fn()
    const user = userEvent.setup()
    renderSidebar({
      searchMode: true,
      searchQuery: '蓝鲸',
      search: {
        ...EMPTY_SEARCH,
        phase: 'ready',
        query: '蓝鲸',
        hits: [hit],
        total: 9,
        indexComplete: true
      },
      onOpenHit
    })

    expect(screen.getByText('9 matches')).toBeInTheDocument()
    expect(screen.getByText('季度经营.xlsx')).toBeInTheDocument()
    expect(screen.getByText('C3')).toBeInTheDocument()
    expect(screen.getByText('蓝鲸', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('计划')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /销售概览.*C3/ }))
    expect(onOpenHit).toHaveBeenCalledWith(hit)
  })

  it('shows a calm empty state when nothing matches', () => {
    renderSidebar({
      searchMode: true,
      searchQuery: '不存在的词',
      search: {
        ...EMPTY_SEARCH,
        phase: 'ready',
        query: '不存在的词',
        indexComplete: true
      }
    })
    expect(screen.getByText('No results for “不存在的词”')).toBeInTheDocument()
    expect(screen.getByText(/Try a shorter keyword/)).toBeInTheDocument()
  })
})

describe('Sidebar sheet tree', () => {
  it('expands a workbook to reveal its sheets and opens a sheet with one click', async () => {
    const onOpenSheet = vi.fn()
    const user = userEvent.setup()
    renderSidebar({ snapshot: treeSnapshot, onOpenSheet })

    expect(screen.queryByRole('button', { name: '销售概览' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Expand 季度经营.xlsx' }))
    await user.click(screen.getByRole('button', { name: '销售概览' }))
    expect(onOpenSheet).toHaveBeenCalledWith('wb_1', 0)

    await user.click(screen.getByRole('button', { name: 'Collapse 季度经营.xlsx' }))
    expect(screen.queryByRole('button', { name: '销售概览' })).not.toBeInTheDocument()
  })

  it('filters by sheet name, highlights the match and keeps only matching sheets', async () => {
    const onOpenSheet = vi.fn()
    const user = userEvent.setup()
    const { container } = renderSidebar({
      snapshot: treeSnapshot,
      filter: '隐藏',
      onOpenSheet
    })

    expect(screen.getByText('1 workbook · 1 sheet')).toBeInTheDocument()
    expect(screen.getByText('隐藏', { selector: '.tree-mark' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '销售概览' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '华东.xlsx, 1 sheet' })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.tree-sheet-row')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: '隐藏明细' }))
    expect(onOpenSheet).toHaveBeenCalledWith('wb_1', 1)
  })

  it('keeps every sheet when the workbook path itself matches', () => {
    renderSidebar({ snapshot: treeSnapshot, filter: '地区' })

    expect(screen.getByRole('button', { name: '销售明细' })).toBeInTheDocument()
    expect(screen.getByText('1 workbook · 1 sheet')).toBeInTheDocument()
    expect(screen.queryByText('季度经营.xlsx')).not.toBeInTheDocument()
  })

  it('offers a clear action when no workbook or sheet matches', async () => {
    const onFilterChange = vi.fn()
    const user = userEvent.setup()
    renderSidebar({ snapshot: treeSnapshot, filter: '不存在', onFilterChange })

    expect(screen.getByText('No workbook or sheet matches')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(onFilterChange).toHaveBeenCalledWith('')
  })
})
