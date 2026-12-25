import { Worker } from 'node:worker_threads'
import type { WorkerCall, WorkerReply } from '@shared/workerProtocol'

export class RpcError extends Error {
  readonly detail?: string

  constructor(message: string, detail?: string) {
    super(message)
    this.name = 'RpcError'
    this.detail = detail
  }
}

interface PendingCall {
  resolve: (value: unknown) => void
  reject: (reason: Error) => void
  timer: NodeJS.Timeout | null
}

/**
 * Small typed RPC around a worker_threads worker. All native module calls run
 * inside workers so a long parse can never block the Electron UI thread.
 */
export class RpcWorker {
  private worker: Worker
  private readonly pending = new Map<number, PendingCall>()
  private nextId = 1
  private disposed = false
  private failed = false

  constructor(
    private readonly scriptPath: string,
    private readonly workerData: unknown,
    readonly label = 'worker'
  ) {
    this.worker = this.spawn()
  }

  private spawn(): Worker {
    const worker = new Worker(this.scriptPath, {
      workerData: this.workerData,
      execArgv: []
    })
    worker.on('message', (message: WorkerReply) => {
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      if (pending.timer) clearTimeout(pending.timer)
      if (message.ok) {
        pending.resolve(message.result)
      } else {
        pending.reject(new RpcError(message.error.message, message.error.stack))
      }
    })
    worker.on('error', (error) => {
      this.failed = true
      this.failAll(new RpcError(`${this.label} failed: ${error.message}`, error.stack))
    })
    worker.on('exit', (code) => {
      if (this.disposed) return
      this.failed = true
      this.failAll(new RpcError(`${this.label} exited unexpectedly (code ${code})`))
    })
    return worker
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) {
      if (pending.timer) clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.pending.clear()
  }

  call<T>(method: string, params: unknown = {}, timeoutMs = 30_000): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new RpcError(`${this.label} is closed`))
    }
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              const pending = this.pending.get(id)
              if (!pending) return
            this.pending.delete(id)
            pending.reject(new RpcError(`${this.label} timed out`))
            this.failed = true
            void this.worker.terminate()
            }, timeoutMs)
          : null
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })
      const message: WorkerCall = { id, method, params }
      try {
        this.worker.postMessage(message)
      } catch (error) {
        this.pending.delete(id)
        if (timer) clearTimeout(timer)
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.failAll(new RpcError(`${this.label} is closed`))
    this.worker.removeAllListeners()
    void this.worker.terminate()
  }

  get alive(): boolean {
    return !this.disposed && !this.failed
  }
}
