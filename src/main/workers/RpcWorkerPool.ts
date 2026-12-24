import { RpcWorker } from './RpcWorker'

interface Job {
  method: string
  params: unknown
  timeoutMs: number
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  epoch: number
}

interface Slot {
  client: RpcWorker
  busy: boolean
  epoch: number
}

/**
 * A tiny two-slot worker pool. If a worker dies or times out, its current job
 * fails and the slot is replaced so the rest of the workspace keeps loading.
 */
export class RpcWorkerPool {
  private slots: Slot[] = []
  private queue: Job[] = []
  private epoch = 0
  private disposed = false

  constructor(
    private readonly scriptPath: string,
    private readonly workerData: unknown,
    private readonly size = 2,
    private readonly label = 'parser'
  ) {}

  call<T>(method: string, params: unknown, timeoutMs = 120_000): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new Error(`${this.label} worker pool is closed`))
    }
    return new Promise<T>((resolve, reject) => {
      this.queue.push({
        method,
        params,
        timeoutMs,
        resolve: resolve as (value: unknown) => void,
        reject,
        epoch: this.epoch
      })
      this.pump()
    })
  }

  private createSlot(epoch: number): Slot {
    const slot: Slot = {
      client: new RpcWorker(this.scriptPath, this.workerData, this.label),
      busy: false,
      epoch
    }
    this.slots.push(slot)
    return slot
  }

  private pump(): void {
    if (this.disposed) return
    while (this.slots.length < this.size) {
      this.createSlot(this.epoch)
    }
    for (const slot of [...this.slots]) {
      if (slot.busy) continue
      const job = this.queue.shift()
      if (!job) return
      if (job.epoch !== this.epoch) {
        job.reject(new Error('Workspace changed'))
        continue
      }
      slot.busy = true
      void slot.client
        .call(job.method, job.params, job.timeoutMs)
        .then((result) => {
          if (job.epoch === this.epoch) job.resolve(result)
          else job.reject(new Error('Workspace changed'))
        })
        .catch((error: unknown) => {
          job.reject(error instanceof Error ? error : new Error(String(error)))
          if (slot.epoch === this.epoch && !this.disposed) {
            slot.client.dispose()
            const index = this.slots.indexOf(slot)
            this.slots = this.slots.filter((candidate) => candidate !== slot)
            if (index >= 0) this.createSlot(this.epoch)
          }
        })
        .finally(() => {
          slot.busy = false
          this.pump()
        })
    }
  }

  /**
   * Cancels all queued and running work. Old workers are terminated; the next
   * call lazily starts a fresh pool.
   */
  reset(): void {
    this.epoch += 1
    for (const job of this.queue) job.reject(new Error('Workspace changed'))
    this.queue = []
    const oldSlots = this.slots
    this.slots = []
    for (const slot of oldSlots) slot.client.dispose()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.reset()
  }
}
