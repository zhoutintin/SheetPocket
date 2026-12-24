// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Sidebar } from '../../src/renderer/src/components/Sidebar'
import { EMPTY_SEARCH } from '../../src/renderer/src/types'
import { EMPTY_SNAPSHOT, type SearchHit, type WorkspaceSnapshot } from '../../src/shared/types'

afterEach(cleanup)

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

describe('Sidebar search results', () => {
  it('renders grouped hit metadata, highlights the matched text and opens the hit', async () => {
    const onOpenHit = vi.fn()
    const user = userEvent.setup()
    render(
      <Sidebar
        snapshot={snapshot}
        selectedId={null}
        onSelectWorkbook={() => undefined}
        onChoose={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
        searchMode
        searchQuery="蓝鲸"
        search={{
          ...EMPTY_SEARCH,
          phase: 'ready',
          query: '蓝鲸',
          hits: [hit],
          total: 9,
          indexComplete: true
        }}
        onOpenHit={onOpenHit}
        onLoadMore={() => undefined}
        onRetrySearch={() => undefined}
        onShowIssues={() => undefined}
      />
    )

    expect(screen.getByText('9 matches')).toBeInTheDocument()
    expect(screen.getByText('季度经营.xlsx')).toBeInTheDocument()
    expect(screen.getByText('C3')).toBeInTheDocument()
    expect(screen.getByText('蓝鲸', { selector: 'mark' })).toBeInTheDocument()
    expect(screen.getByText('计划')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /销售概览.*C3/ }))
    expect(onOpenHit).toHaveBeenCalledWith(hit)
  })

  it('shows a calm empty state when nothing matches', () => {
    render(
      <Sidebar
        snapshot={{ ...snapshot, stats: { ...snapshot.stats, totalSheets: 0 } }}
        selectedId={null}
        onSelectWorkbook={() => undefined}
        onChoose={() => undefined}
        onRefresh={() => undefined}
        refreshing={false}
        searchMode
        searchQuery="不存在的词"
        search={{
          ...EMPTY_SEARCH,
          phase: 'ready',
          query: '不存在的词',
          indexComplete: true
        }}
        onOpenHit={() => undefined}
        onLoadMore={() => undefined}
        onRetrySearch={() => undefined}
        onShowIssues={() => undefined}
      />
    )
    expect(screen.getByText('No results for “不存在的词”')).toBeInTheDocument()
    expect(screen.getByText(/Try a shorter keyword/)).toBeInTheDocument()
  })
})
