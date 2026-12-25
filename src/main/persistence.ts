import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { NativeSearchDoc, PersistedCacheEntry, WorkspaceCacheFile } from '@shared/types'
import {
  DEFAULT_PREFERENCES,
  isLocale,
  isTheme,
  type AppPreferences,
  type Locale,
  type Theme
} from '@shared/prefs'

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
  theme: Theme
  locale: Locale
}

async function atomicWrite(filePath: string, data: Buffer | string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.${randomUUID()}.tmp`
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
    windowBounds: null,
    theme: DEFAULT_PREFERENCES.theme,
    locale: DEFAULT_PREFERENCES.locale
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
              : null,
          theme: isTheme(raw.theme) ? raw.theme : DEFAULT_PREFERENCES.theme,
          locale: isLocale(raw.locale) ? raw.locale : DEFAULT_PREFERENCES.locale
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

  get preferences(): AppPreferences {
    return { theme: this.data.theme, locale: this.data.locale }
  }

  get theme(): Theme {
    return this.data.theme
  }

  get locale(): Locale {
    return this.data.locale
  }

  setLastWorkspace(root: string | null): void {
    this.data.lastWorkspace = root
    this.queueSave()
  }

  setWindowBounds(bounds: WindowBounds): void {
    this.data.windowBounds = bounds
    this.queueSave()
  }

  setPreferences(patch: Partial<AppPreferences>): AppPreferences {
    if (isTheme(patch.theme)) this.data.theme = patch.theme
    if (isLocale(patch.locale)) this.data.locale = patch.locale
    this.queueSave()
    return this.preferences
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

interface CacheManifest {
  version: number
  parserVersion: string
  root: string
  savedAt: number
  entries: Array<{
    fingerprint: string
    summary: PersistedCacheEntry['summary']
    docCount?: number
  }>
}

async function readGzipJson<T>(filePath: string): Promise<T> {
  const raw = await readFile(filePath)
  return JSON.parse((await gunzipAsync(raw)).toString('utf8')) as T
}

async function writeGzipJson(filePath: string, value: unknown): Promise<void> {
  const data = await gzipAsync(Buffer.from(JSON.stringify(value), 'utf8'), { level: 5 })
  await atomicWrite(filePath, data)
}

function isCacheFile(value: unknown): value is WorkspaceCacheFile {
  if (!value || typeof value !== 'object') return false
  const cache = value as Partial<WorkspaceCacheFile>
  return (
    typeof cache.version === 'number' &&
    typeof cache.parserVersion === 'string' &&
    typeof cache.root === 'string' &&
    Array.isArray(cache.entries)
  )
}

export class WorkspaceCacheStore {
  private readonly legacyPath: string
  private readonly cacheDir: string
  private readonly manifestPath: string
  private readonly docsDir: string
  private readonly indexDir: string

  constructor(userDataPath: string) {
    this.legacyPath = join(userDataPath, 'workspace-cache.json.gz')
    this.cacheDir = join(userDataPath, 'workspace-cache')
    this.manifestPath = join(this.cacheDir, 'manifest.json.gz')
    this.docsDir = join(this.cacheDir, 'docs')
    this.indexDir = join(this.cacheDir, 'index')
  }

  async read(): Promise<WorkspaceCacheFile | null> {
    const sharded = await this.readSharded()
    if (sharded) return sharded
    const legacy = await this.readLegacy()
    if (!legacy) return null
    try {
      await this.write(legacy)
    } catch (error) {
      console.warn('[workspace] cache migration failed:', error)
    }
    return legacy
  }

  async readManifest(): Promise<WorkspaceCacheFile | null> {
    const manifest = await this.readManifestFile()
    if (manifest) {
      return {
        version: manifest.version,
        parserVersion: manifest.parserVersion,
        root: manifest.root,
        savedAt: manifest.savedAt,
        entries: manifest.entries.map((entry) => ({
          fingerprint: entry.fingerprint,
          summary: entry.summary,
          docCount: entry.docCount ?? 0
        }))
      }
    }
    return this.read()
  }

  shardPath(workbookId: string): string {
    return this.docsPath(workbookId)
  }

  indexPath(workbookId: string): string {
    return join(this.indexDir, `${workbookId}.idx`)
  }

  async write(cache: WorkspaceCacheFile): Promise<void> {
    await mkdir(this.docsDir, { recursive: true })
    await mkdir(this.indexDir, { recursive: true })
    const keep = new Set<string>()
    const keepIndex = new Set<string>()
    for (const entry of cache.entries) {
      const workbookId = entry.summary?.id
      if (!workbookId) continue
      keep.add(`${workbookId}.json.gz`)
      keepIndex.add(`${workbookId}.idx`)
      if (Array.isArray(entry.docs)) {
        await writeGzipJson(this.docsPath(workbookId), entry.docs)
      }
    }
    const manifest: CacheManifest = {
      version: cache.version,
      parserVersion: cache.parserVersion,
      root: cache.root,
      savedAt: cache.savedAt,
      entries: cache.entries.map((entry) => ({
        fingerprint: entry.fingerprint,
        summary: entry.summary,
        docCount: entry.docCount ?? entry.docs?.length ?? 0
      }))
    }
    await writeGzipJson(this.manifestPath, manifest)
    await this.removeStaleShards(keep)
    await this.removeStaleIndexes(keepIndex)
    await this.removeLegacy()
  }

  async clear(): Promise<void> {
    await rm(this.cacheDir, { recursive: true, force: true }).catch(() => undefined)
    await this.removeLegacy()
  }

  private docsPath(workbookId: string): string {
    return join(this.docsDir, `${workbookId}.json.gz`)
  }

  private async readManifestFile(): Promise<CacheManifest | null> {
    try {
      const manifest = await readGzipJson<CacheManifest>(this.manifestPath)
      if (
        !manifest ||
        typeof manifest.version !== 'number' ||
        typeof manifest.parserVersion !== 'string' ||
        typeof manifest.root !== 'string' ||
        !Array.isArray(manifest.entries)
      ) {
        return null
      }
      return manifest
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        await rm(this.cacheDir, { recursive: true, force: true }).catch(() => undefined)
      }
      return null
    }
  }

  private async readSharded(): Promise<WorkspaceCacheFile | null> {
    try {
      const manifest = await this.readManifestFile()
      if (!manifest) return null
      const loaded = await Promise.all(
        manifest.entries.map(async (entry) => {
          const workbookId = entry.summary?.id
          if (!workbookId || !entry.summary || entry.summary.state !== 'ready') return null
          try {
            const docs = await readGzipJson<NativeSearchDoc[]>(this.docsPath(workbookId))
            if (!Array.isArray(docs)) return null
            return {
              fingerprint: entry.fingerprint,
              summary: entry.summary,
              docs
            } satisfies PersistedCacheEntry
          } catch {
            // A missing or corrupt shard only rebuilds that workbook.
            return null
          }
        })
      )
      return {
        version: manifest.version,
        parserVersion: manifest.parserVersion,
        root: manifest.root,
        savedAt: manifest.savedAt,
        entries: loaded.filter((entry) => entry !== null)
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        await rm(this.cacheDir, { recursive: true, force: true }).catch(() => undefined)
      }
      return null
    }
  }

  private async readLegacy(): Promise<WorkspaceCacheFile | null> {
    try {
      const parsed = await readGzipJson<WorkspaceCacheFile>(this.legacyPath)
      return isCacheFile(parsed) ? parsed : null
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') {
        await this.removeLegacy()
      }
      return null
    }
  }

  private async removeStaleShards(keep: Set<string>): Promise<void> {
    try {
      const files = await readdir(this.docsDir)
      await Promise.all(
        files
          .filter((file) => file.endsWith('.json.gz') && !keep.has(file))
          .map((file) => unlink(join(this.docsDir, file)).catch(() => undefined))
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  private async removeStaleIndexes(keep: Set<string>): Promise<void> {
    try {
      const files = await readdir(this.indexDir)
      await Promise.all(
        files
          .filter((file) => file.endsWith('.idx') && !keep.has(file))
          .map((file) => unlink(join(this.indexDir, file)).catch(() => undefined))
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }

  private async removeLegacy(): Promise<void> {
    try {
      await unlink(this.legacyPath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}
