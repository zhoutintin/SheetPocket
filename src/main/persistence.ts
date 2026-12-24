import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { WorkspaceCacheFile } from '@shared/types'

const gzipAsync = promisify(gzip)
const gunzipAsync = promisify(gunzip)

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
  maximized?: boolean
}

export interface SettingsData {
  version: 1
  lastWorkspace: string | null
  windowBounds: WindowBounds | null
}

async function atomicWrite(filePath: string, data: Buffer | string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.tmp`
  await writeFile(temporary, data)
  try {
    await rename(temporary, filePath)
  } catch {
    try {
      await unlink(filePath)
    } catch {
      // best effort; the rename below reports the real error
    }
    await rename(temporary, filePath)
  }
}

export class SettingsStore {
  private data: SettingsData = {
    version: 1,
    lastWorkspace: null,
    windowBounds: null
  }
  private loaded = false
  private writeChain: Promise<void> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  async load(): Promise<SettingsData> {
    if (this.loaded) return this.data
    this.loaded = true
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as Partial<SettingsData>
      if (raw && raw.version === 1) {
        this.data = {
          version: 1,
          lastWorkspace: typeof raw.lastWorkspace === 'string' ? raw.lastWorkspace : null,
          windowBounds:
            raw.windowBounds &&
            typeof raw.windowBounds.width === 'number' &&
            typeof raw.windowBounds.height === 'number'
              ? raw.windowBounds
              : null
        }
      }
    } catch {
      // Missing or corrupt settings simply mean a clean first start.
    }
    return this.data
  }

  get lastWorkspace(): string | null {
    return this.data.lastWorkspace
  }

  get windowBounds(): WindowBounds | null {
    return this.data.windowBounds
  }

  setLastWorkspace(root: string | null): void {
    this.data.lastWorkspace = root
    this.queueSave()
  }

  setWindowBounds(bounds: WindowBounds): void {
    this.data.windowBounds = bounds
    this.queueSave()
  }

  private queueSave(): void {
    const snapshot = JSON.stringify(this.data, null, 2)
    this.writeChain = this.writeChain
      .then(() => atomicWrite(this.filePath, snapshot))
      .catch((error) => {
        console.warn('[settings] failed to save:', error)
      })
  }

  async flush(): Promise<void> {
    await this.writeChain
  }
}

export class WorkspaceCacheStore {
  private readonly filePath: string

  constructor(userDataPath: string) {
    this.filePath = join(userDataPath, 'workspace-cache.json.gz')
  }

  async read(): Promise<WorkspaceCacheFile | null> {
    try {
      const raw = await readFile(this.filePath)
      const parsed = JSON.parse((await gunzipAsync(raw)).toString('utf8')) as WorkspaceCacheFile
      if (
        !parsed ||
        typeof parsed.version !== 'number' ||
        typeof parsed.parserVersion !== 'string' ||
        typeof parsed.root !== 'string' ||
        !Array.isArray(parsed.entries)
      ) {
        return null
      }
      return parsed
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        // Corrupt cache must never block startup. Delete it so it can be rebuilt.
        await this.clear().catch(() => undefined)
      }
      return null
    }
  }

  async write(cache: WorkspaceCacheFile): Promise<void> {
    const data = await gzipAsync(Buffer.from(JSON.stringify(cache), 'utf8'), { level: 5 })
    await atomicWrite(this.filePath, data)
  }

  async clear(): Promise<void> {
    try {
      await unlink(this.filePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
