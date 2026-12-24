import type {
  AppError,
  SearchHit,
  VcsKind,
  VcsProgressEvent,
  VcsTarget,
  VcsUpdateResult
} from '@shared/types'

export interface SearchViewState {
  phase: 'idle' | 'loading' | 'ready' | 'error'
  query: string
  hits: SearchHit[]
  total: number
  truncated: boolean
  nextCursor: number | null
  indexComplete: boolean
  loadingMore: boolean
  error: AppError | null
  generation: number | null
}

export const EMPTY_SEARCH: SearchViewState = {
  phase: 'idle',
  query: '',
  hits: [],
  total: 0,
  truncated: false,
  nextCursor: null,
  indexComplete: true,
  loadingMore: false,
  error: null,
  generation: null
}

export interface SearchJump {
  row: number
  col: number
  nonce: number
}

export type PaneView =
  | { mode: 'overview' }
  | {
      mode: 'sheet'
      sheetIndex: number
      seedRow: number
      seedCol: number
      seedNonce: number
      jump: SearchJump | null
    }

export type VcsDialogState =
  | { type: 'choice'; targets: VcsTarget[] }
  | { type: 'confirm'; kind: VcsKind; result: VcsUpdateResult }
  | {
      type: 'running'
      kind: VcsKind
      logs: Array<{ phase: VcsProgressEvent['phase']; message: string }>
      cancellable: boolean
      cancelling: boolean
    }
  | { type: 'result'; kind: VcsKind; result: VcsUpdateResult }

export interface NoticeState {
  title: string
  message: string
  lines?: string[]
  detail?: string | null
  tone?: 'info' | 'warning' | 'danger'
}

export interface ToastState {
  id: number
  message: string
  tone: 'success' | 'info' | 'error'
}
