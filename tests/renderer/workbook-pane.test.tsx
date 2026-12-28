// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkbookPane } from '../../src/renderer/src/components/WorkbookPane'
import { SheetView } from '../../src/renderer/src/components/SheetView'
import type {
  SheetCell,
  SheetFilterRequest,
  SheetSummary,
  SheetWindowRequest,
  WorkbookSummary
} from '../../src/shared/types'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const sheets: SheetSummary[] = [
  {
    index: 0,
    name: '销售概览',
    visibility: 'visible',
    kind: 'worksheet',
    rowCount: 4,
    colCount: 3,
    firstRow: 1,
    firstCol: 1,
    preview: '产品'
  },
  {
    index: 1,
    name: '隐藏明细',
    visibility: 'hidden',
    kind: 'worksheet',
    rowCount: 4,
    colCount: 2,
    firstRow: 1,
    firstCol: 1,
    preview: '编号'
  },
  {
    index: 2,
    name: '内部数据',
    visibility: 'veryHidden',
    kind: 'worksheet',
    rowCount: 1,
    colCount: 2,
    firstRow: 1,
    firstCol: 1,
    preview: '仅内部可见'
  },
  {
    index: 3,
    name: '空白',
    visibility: 'visible',
    kind: 'worksheet',
    rowCount: 0,
    colCount: 0,
    firstRow: 0,
    firstCol: 0,
    preview: null
  }
]

const workbook: WorkbookSummary = {
  id: 'wb_1',
  name: '季度经营.xlsx',
  relativePath: '季度经营.xlsx',
  directory: '',
  size: 19321,
  mtimeMs: Date.now(),
  state: 'ready',
  sheets,
  error: null
}

describe('WorkbookPane overview', () => {
  it('shows every sheet including hidden, very hidden and empty sheets in order', async () => {
    const onOpenSheet = vi.fn()
    const user = userEvent.setup()
    render(
      <WorkbookPane
        workbook={workbook}
        emptyFolder={false}
        view={{ mode: 'overview' }}
        onViewChange={() => undefined}
        onOpenSheet={onOpenSheet}
        onRevealWorkbook={() => undefined}
        onChooseFolder={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
      />
    )

    expect(screen.getByRole('heading', { name: '季度经营.xlsx' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sheets' })).toBeInTheDocument()
    expect(screen.getByText('Hidden')).toBeInTheDocument()
    expect(screen.getByText('Very hidden')).toBeInTheDocument()
    expect(screen.getByText('Empty sheet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Open sheet/ })).toHaveLength(4)

    await user.click(screen.getByRole('button', { name: 'Open sheet 隐藏明细' }))
    expect(onOpenSheet).toHaveBeenCalledWith(1)
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
  })

  it('shows an unreadable-workbook explanation with expandable details', () => {
    render(
      <WorkbookPane
        workbook={{
          ...workbook,
          state: 'error',
          sheets: [],
          error: {
            code: 'workbook-unreadable',
            message: 'This workbook could not be read. It may be damaged or use an unsupported format.',
            detail: 'XLSX parse error: bad zip'
          }
        }}
        emptyFolder={false}
        view={{ mode: 'overview' }}
        onViewChange={() => undefined}
        onOpenSheet={() => undefined}
        onRevealWorkbook={() => undefined}
        onChooseFolder={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
      />
    )
    expect(screen.getByRole('alert')).toHaveTextContent('This workbook could not be read')
    expect(screen.getByText('Technical details')).toBeInTheDocument()
    expect(screen.getByText('XLSX parse error: bad zip')).toBeInTheDocument()
  })
})

describe('SheetView', () => {
  const sheetCells: SheetCell[] = [
    {
      row: 1,
      col: 1,
      address: 'A1',
      text: '产品',
      valueType: 'string',
      formula: null,
      comment: '产品字段的说明'
    },
    { row: 1, col: 2, address: 'B1', text: '金额', valueType: 'string', formula: null },
    { row: 1, col: 3, address: 'C1', text: '备注', valueType: 'string', formula: null },
    { row: 2, col: 1, address: 'A2', text: '苹果', valueType: 'string', formula: null },
    { row: 2, col: 2, address: 'B2', text: '120', valueType: 'number', formula: null },
    { row: 2, col: 3, address: 'C2', text: '华北直营', valueType: 'string', formula: null },
    { row: 3, col: 1, address: 'A3', text: '香蕉', valueType: 'string', formula: null },
    { row: 3, col: 2, address: 'B3', text: '80', valueType: 'number', formula: null },
    {
      row: 3,
      col: 3,
      address: 'C3',
      text: '蓝鲸计划',
      valueType: 'string',
      formula: null,
      comment: '热销商品说明'
    },
    { row: 4, col: 1, address: 'A4', text: '合计', valueType: 'string', formula: null },
    {
      row: 4,
      col: 2,
      address: 'B4',
      text: '200',
      valueType: 'number',
      formula: '=SUM(B2:B3)'
    },
    { row: 4, col: 3, address: 'C4', text: '年度销售报表', valueType: 'string', formula: null }
  ]

  function installSheetApi(filterImpl?: (request: SheetFilterRequest) => Promise<unknown>): {
    requestWindow: ReturnType<typeof vi.fn>
    filter: ReturnType<typeof vi.fn>
  } {
    const requestWindow = vi.fn(async (request: SheetWindowRequest) => ({
      ok: true,
      data: {
        startRow: request.startRow,
        startCol: request.startCol,
        totalRows: 4,
        totalCols: 3,
        cells: sheetCells.filter(
          (cell) =>
            cell.row >= request.startRow &&
            cell.row < request.startRow + request.rowCount &&
            cell.col >= request.startCol &&
            cell.col < request.startCol + request.colCount
        )
      }
    }))
    const filter = vi.fn(filterImpl ?? (async () => ({ ok: true, data: null })))
    Object.defineProperty(window, 'sheetpocket', {
      configurable: true,
      value: { sheet: { window: requestWindow, filter } }
    })
    return { requestWindow, filter }
  }

  it('loads the field header and one bounded data window through the preload API', async () => {
    const { requestWindow } = installSheetApi()
    render(
      <SheetView
        workbookId="wb_1"
        workbookMtimeMs={1}
        sheetIndex={0}
        sheet={sheets[0]!}
        seedRow={1}
        seedCol={1}
        jump={null}
      />
    )

    await waitFor(() => expect(requestWindow).toHaveBeenCalledTimes(2))
    expect(requestWindow).toHaveBeenCalledWith({
      workbookId: 'wb_1',
      sheetIndex: 0,
      startRow: 1,
      startCol: 1,
      rowCount: 1,
      colCount: 3
    })
    expect(requestWindow).toHaveBeenCalledWith({
      workbookId: 'wb_1',
      sheetIndex: 0,
      startRow: 2,
      startCol: 1,
      rowCount: 200,
      colCount: 80
    })
    expect(await screen.findByText('蓝鲸计划')).toBeInTheDocument()
    expect(screen.getByText('120')).toBeInTheDocument()
    expect(screen.getByText('ƒ')).toBeInTheDocument()
    expect(screen.getByText('4 rows × 3 columns')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: '销售概览 cell preview' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '产品' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '备注' })).toBeInTheDocument()
    const productHeader = screen.getByRole('columnheader', { name: '产品' })
    expect(productHeader.getAttribute('title')).toContain('产品字段的说明')
    expect(productHeader.querySelector('.grid-col-comment')).not.toBeNull()
    expect(screen.getByText('蓝鲸计划').closest('td')?.getAttribute('title')).toContain(
      '热销商品说明'
    )
  })

  it('filters the whole sheet by content, highlights matches and clears back to the grid', async () => {
    const filter = vi.fn(async (request: SheetFilterRequest) => ({
      ok: true,
      data: {
        query: request.query,
        rows: [{ row: 3, cells: sheetCells.filter((cell) => cell.row === 3) }],
        matchedRows: 1,
        totalRows: 4,
        columnCount: 3,
        totalColumns: 3,
        truncated: false,
        tookMs: 2
      }
    }))
    const { requestWindow } = installSheetApi(filter)
    const user = userEvent.setup()
    const { container } = render(
      <SheetView
        workbookId="wb_1"
        workbookMtimeMs={1}
        sheetIndex={0}
        sheet={sheets[0]!}
        seedRow={2}
        seedCol={1}
        jump={null}
      />
    )

    expect(await screen.findByText('苹果')).toBeInTheDocument()
    await user.type(
      screen.getByRole('textbox', { name: 'Search cells in this sheet' }),
      '蓝鲸'
    )
    await waitFor(() => expect(filter).toHaveBeenCalledTimes(1))
    expect(filter).toHaveBeenCalledWith({
      workbookId: 'wb_1',
      sheetIndex: 0,
      query: '蓝鲸',
      maxRows: 500,
      maxCols: 3
    })
    expect(
      await screen.findByText('Showing 1 / 3 rows · 3 fields · Located C3')
    ).toBeInTheDocument()
    expect(container.querySelector('.hit-cell')?.textContent).toContain('蓝鲸计划')
    expect(container.querySelector('mark.cell-mark')?.textContent).toBe('蓝鲸')
    expect(screen.queryByText('苹果')).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: '产品' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Search cells in this sheet' })).toHaveValue('')
    )
    expect(await screen.findByText('苹果')).toBeInTheDocument()
    expect(requestWindow.mock.calls.length).toBeGreaterThanOrEqual(4)
  })
})
