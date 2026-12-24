import { spawn, type ChildProcess } from 'node:child_process'

export interface RunProcessOptions {
  cwd?: string
  env?: NodeJS.ProcessEnv
  timeoutMs?: number
  signal?: AbortSignal
  maxBytes?: number
}

export interface RunProcessResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  canceled: boolean
  error: string | null
}

function killTree(child: ChildProcess): void {
  if (!child.pid) return
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        windowsHide: true,
        stdio: 'ignore'
      })
      killer.unref()
    } catch {
      child.kill()
    }
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
}

/**
 * Runs a binary directly with an argv array (never through a shell). Output is
 * bounded, cancellation kills the whole process tree, and the promise always
 * settles even if a child ignores a kill request.
 */
export function runProcess(
  command: string,
  args: string[],
  options: RunProcessOptions = {}
): Promise<RunProcessResult> {
  const maxBytes = options.maxBytes ?? 2_000_000
  if (options.signal?.aborted) {
    return Promise.resolve({
      code: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      canceled: true,
      error: null
    })
  }

  return new Promise<RunProcessResult>((resolve) => {
    let child: ChildProcess
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        windowsHide: true,
        shell: false,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({
        code: null,
        stdout: '',
        stderr: '',
        timedOut: false,
        canceled: false,
        error: error instanceof Error ? error.message : String(error)
      })
      return
    }

    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let settled = false
    let timedOut = false
    let canceled = false
    let childError: string | null = null
    let timeout: NodeJS.Timeout | null = null
    let forceFinish: NodeJS.Timeout | null = null

    const append = (chunks: Buffer[], chunk: Buffer, used: number): number => {
      const remaining = maxBytes - used
      if (remaining <= 0) return used
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      chunks.push(slice)
      return used + slice.length
    }

    const cleanup = (): void => {
      if (timeout) clearTimeout(timeout)
      if (forceFinish) clearTimeout(forceFinish)
      timeout = null
      forceFinish = null
      options.signal?.removeEventListener('abort', onAbort)
    }

    const finish = (code: number | null, error: string | null = null): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve({
        code,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
        timedOut,
        canceled,
        error: error ?? childError
      })
    }

    const terminate = (): void => {
      if (!settled) killTree(child)
      if (!forceFinish) {
        forceFinish = setTimeout(() => finish(null), 2_000)
      }
    }

    const onAbort = (): void => {
      canceled = true
      terminate()
    }

    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.timeoutMs && options.timeoutMs > 0) {
      timeout = setTimeout(() => {
        timedOut = true
        terminate()
      }, options.timeoutMs)
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBytes = append(stdout, chunk, stdoutBytes)
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBytes = append(stderr, chunk, stderrBytes)
    })
    child.on('error', (error) => {
      childError = error.message
      finish(null, error.message)
    })
    child.on('close', (code) => finish(code))
  })
}

export function stripTerminalControl(text: string): string {
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
}
