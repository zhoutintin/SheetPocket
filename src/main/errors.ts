export class ServiceError extends Error {
  readonly code: string
  readonly detail: string | null

  constructor(code: string, message: string, detail?: string | null) {
    super(message)
    this.name = 'ServiceError'
    this.code = code
    this.detail = detail ?? null
  }
}
