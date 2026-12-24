export interface WorkerCall {
  id: number
  method: string
  params: unknown
}

export interface WorkerErrorShape {
  message: string
  stack?: string
}

export type WorkerReply =
  | { id: number; ok: true; result: unknown }
  | { id: number; ok: false; error: WorkerErrorShape }
