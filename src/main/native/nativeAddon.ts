import type {
  NativeParsedWorkbook,
  NativePreviewWindow,
  NativeSearchDoc,
  NativeSearchResponse
} from '@shared/types'

export interface NativeWorkbookPreview {
  sheetCount(): number
  window(
    sheetIndex: number,
    startRow: number,
    startCol: number,
    rowCount: number,
    colCount: number
  ): NativePreviewWindow
}

export interface NativeSearchStats {
  workbookCount: number
  docCount: number
}

export interface NativeSearchIndex {
  addWorkbook(workbookId: string, docs: NativeSearchDoc[]): void
  saveWorkbook(workbookId: string, path: string): void
  loadWorkbook(workbookId: string, path: string): void
  removeWorkbook(workbookId: string): void
  clear(): void
  stats(): NativeSearchStats
  search(query: string, maxResults?: number): NativeSearchResponse
}

export interface NativeAddon {
  nativeVersion(): string
  parseWorkbook(path: string): NativeParsedWorkbook
  WorkbookPreview: new (path: string) => NativeWorkbookPreview
  SearchIndex: new () => NativeSearchIndex
}
