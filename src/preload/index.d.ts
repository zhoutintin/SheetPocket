import type { SheetPocketApi } from '../shared/types'

declare global {
  interface Window {
    sheetpocket: SheetPocketApi
  }
}

export {}
