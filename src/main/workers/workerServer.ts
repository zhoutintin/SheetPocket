import type { WorkerReply } from '@shared/workerProtocol'

export function serializeWorkerError(error: unknown): { message: string; stack?: string } {
  if (error instanceof Error) {
    return { message: error.message, stack: error.stack }
  }
  return { message: String(error) }
}

export function replyOk(id: number, result: unknown): WorkerReply {
  return { id, ok: true, result }
}

export function replyError(id: number, error: unknown): WorkerReply {
  return { id, ok: false, error: serializeWorkerError(error) }
}
