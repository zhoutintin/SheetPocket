// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { WorkbookPane } from '../../src/renderer/src/components/WorkbookPane'
import { SheetView } from '../../src/renderer/src/components/SheetView'
import type { SheetSummary, WorkbookSummary } from '../../src/shared/types'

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
    await user.click(screen.getByRole('tab', { name: /内部数据/ }))
    expect(onOpenSheet).toHaveBeenCalledWith(2)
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
  it('loads one bounded window through the preload API and renders typed cells', async () => {
    const requestWindow = vi.fn().mockResolvedValue({
      ok: true,
      data: {
        startRow: 1,
        startCol: 1,
        totalRows: 4,
        totalCols: 3,
        cells: [
          { row: 1, col: 1, address: 'A1', text: '产品', valueType: 'string', formula: null },
          { row: 2, col: 2, address: 'B2', text: '120', valueType: 'number', formula: null },
          {
            row: 4,
            col: 2,
            address: 'B4',
            text: '200',
            valueType: 'number',
            formula: '=SUM(B2:B3)'
          },
          { row: 3, col: 3, address: 'C3', text: '蓝鲸计划', valueType: 'string', formula: null }
        ]
      }
    })
    Object.defineProperty(window, 'sheetpocket', {
      configurable: true,
      value: { sheet: { window: requestWindow } }
    })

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

    await waitFor(() => expect(requestWindow).toHaveBeenCalledTimes(1))
    expect(requestWindow).toHaveBeenCalledWith({
      workbookId: 'wb_1',
      sheetIndex: 0,
      startRow: 1,
      startCol: 1,
      rowCount: 200,
      colCount: 80
    })
    expect(await screen.findByText('蓝鲸计划')).toBeInTheDocument()
    expect(screen.getByText('120')).toBeInTheDocument()
    expect(screen.getByText('ƒ')).toBeInTheDocument()
    expect(screen.getByText('4 rows × 3 columns')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: '销售概览 cell preview' })).toBeInTheDocument()
  })
})
