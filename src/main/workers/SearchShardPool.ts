import type { NativeSearchDoc, NativeSearchHit, NativeSearchResponse } from '@shared/types'
import { RpcWorker } from './RpcWorker'

export interface CachedWorkbookShard {
  workbookId: string
  shardPath: string
  indexPath?: string
}

export interface WorkbookDocsShard {
  workbookId: string
  docs: NativeSearchDoc[]
  indexPath?: string
}

const INDEX_TIMEOUT_MS = 60_000
const SEARCH_TIMEOUT_MS = 30_000

/**
 * Stable FNV-1a mapping. A workbook always lives in the same shard for the
 * lifetime of a workspace, so updates and removals target one worker only.
 */
export function searchShardFor(workbookId: string, shardCount: number): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < workbookId.length; index += 1) {
    hash ^= workbookId.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0) % Math.max(1, shardCount)
}

function compareNativeHits(left: NativeSearchHit, right: NativeSearchHit): number {
  if (left.workbookId !== right.workbookId) return left.workbookId < right.workbookId ? -1 : 1
  if (left.sheetIndex !== right.sheetIndex) return left.sheetIndex - right.sheetIndex
  if (left.row !== right.row) return left.row - right.row
  if (left.col !== right.col) return left.col - right.col
  return (left.field === 'value' ? 0 : 1) - (right.field === 'value' ? 0 : 1)
}

/**
 * Owns one native SearchIndex per worker and broadcasts reads to every shard.
 * The renderer still sees one logical index; only this main-process pool knows
 * that documents are partitioned by workbookId.
 */
export class SearchShardPool {
  readonly size: number
  private workers: RpcWorker[] = []

  constructor(
    private readonly scriptPath: string,
    private readonly workerData: unknown,
    size = 4
  ) {
    this.size = Math.max(1, Math.floor(Number.isFinite(size) ? size : 1))
    this.workers = Array.from({ length: this.size }, (_, index) => this.spawn(index))
  }

  private spawn(index: number): RpcWorker {
    return new RpcWorker(this.scriptPath, this.workerData, `Search shard ${index + 1}/${this.size}`)
  }

  shardFor(workbookId: string): number {
    return searchShardFor(workbookId, this.size)
  }

  addCachedWorkbooksOnShard(shard: number, workbooks: CachedWorkbookShard[]): Promise<void> {
    return this.callOnShard<void>(shard, 'addCachedWorkbooks', { workbooks }, INDEX_TIMEOUT_MS)
  }

  addWorkbooksOnShard(shard: number, workbooks: WorkbookDocsShard[]): Promise<void> {
    return this.callOnShard<void>(shard, 'addWorkbooks', { workbooks }, INDEX_TIMEOUT_MS)
  }

  async addCachedWorkbooks(workbooks: CachedWorkbookShard[]): Promise<void> {
    await Promise.all(
      this.groupByShard(workbooks, (workbook) => workbook.workbookId).map(([shard, group]) =>
        this.addCachedWorkbooksOnShard(shard, group)
      )
    )
  }

  async addWorkbooks(workbooks: WorkbookDocsShard[]): Promise<void> {
    await Promise.all(
      this.groupByShard(workbooks, (workbook) => workbook.workbookId).map(([shard, group]) =>
        this.addWorkbooksOnShard(shard, group)
      )
    )
  }

  async removeWorkbook(workbookId: string): Promise<void> {
    await this.callOnShard<void>(
      this.shardFor(workbookId),
      'removeWorkbook',
      { workbookId },
      INDEX_TIMEOUT_MS
    )
  }

  async search(query: string, maxResults: number): Promise<NativeSearchResponse> {
    const responses = await Promise.all(
      this.workers.map((worker) =>
        worker.call<NativeSearchResponse>('search', { query, maxResults }, SEARCH_TIMEOUT_MS)
      )
    )
    const total = responses.reduce((sum, response) => sum + response.total, 0)
    const hits = responses
      .flatMap((response) => response.hits)
      .sort(compareNativeHits)
      .slice(0, maxResults)
    return {
      query: responses[0]?.query ?? query.trim(),
      hits,
      total,
      truncated: total > maxResults,
      indexedDocs: responses.reduce((sum, response) => sum + response.indexedDocs, 0),
      indexedWorkbooks: responses.reduce((sum, response) => sum + response.indexedWorkbooks, 0)
    }
  }

  reset(): void {
    for (const worker of this.workers) worker.dispose()
    this.workers = Array.from({ length: this.size }, (_, index) => this.spawn(index))
  }

  isShardAlive(shard: number): boolean {
    return this.workers[shard]?.alive ?? false
  }

  restartShard(shard: number): void {
    this.workers[shard]?.dispose()
    if (shard >= 0 && shard < this.size) this.workers[shard] = this.spawn(shard)
  }

  dispose(): void {
    for (const worker of this.workers) worker.dispose()
    this.workers = []
  }

  private callOnShard<T>(
    shard: number,
    method: string,
    params: unknown,
    timeoutMs: number
  ): Promise<T> {
    const worker = this.workers[shard]
    if (!worker) return Promise.reject(new Error(`Search shard ${shard} is unavailable`))
    return worker.call<T>(method, params, timeoutMs)
  }

  private groupByShard<T>(
    items: T[],
    getWorkbookId: (item: T) => string
  ): Array<[number, T[]]> {
    const groups = new Map<number, T[]>()
    for (const item of items) {
      const shard = this.shardFor(getWorkbookId(item))
      const group = groups.get(shard)
      if (group) group.push(item)
      else groups.set(shard, [item])
    }
    return [...groups.entries()]
  }
}
