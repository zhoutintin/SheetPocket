import { createHash } from 'node:crypto'
import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import type { UserIssue } from '@shared/types'

export const EXCEL_EXTENSIONS = new Set(['.xlsx', '.xlsm', '.xlsb', '.xls'])

export interface ScannedFile {
  id: string
  absolutePath: string
  relativePath: string
  directory: string
  name: string
  size: number
  mtimeMs: number
  fingerprint: string
}

export interface ScanResult {
  root: string
  files: ScannedFile[]
  issues: UserIssue[]
  skippedDirectories: number
}

export class WorkspaceAccessError extends Error {
  readonly code: string

  constructor(code: string, message: string, detail?: string) {
    super(message)
    this.name = 'WorkspaceAccessError'
    this.code = code
    if (detail) this.cause = new Error(detail)
  }
}

export function isExcelFileName(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower.startsWith('~$')) return false
  return EXCEL_EXTENSIONS.has(extname(lower))
}

export function isExcelPath(filePath: string): boolean {
  return isExcelFileName(basename(filePath))
}

export function toPortableRelative(root: string, absolutePath: string): string {
  return relative(root, absolutePath).split(sep).join('/')
}

export function workbookIdForPath(relativePath: string): string {
  return 'wb_' + createHash('sha1').update(relativePath.toLowerCase()).digest('hex').slice(0, 20)
}

export function fingerprintFor(size: number, mtimeMs: number): string {
  return `${size}:${Math.round(mtimeMs)}`
}

function describeFsError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const directoryCollator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base'
})

function compareFiles(a: ScannedFile, b: ScannedFile): number {
  return (
    directoryCollator.compare(a.directory, b.directory) ||
    directoryCollator.compare(a.name, b.name) ||
    a.relativePath.localeCompare(b.relativePath)
  )
}

/**
 * Recursively enumerates real Excel files without following junctions or
 * symlinks. VCS metadata and Excel owner-lock files are deliberately ignored.
 */
export async function scanWorkspace(inputRoot: string): Promise<ScanResult> {
  const root = resolve(inputRoot)
  let rootInfo
  try {
    rootInfo = await stat(root)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      throw new WorkspaceAccessError(
        'WORKSPACE_NOT_FOUND',
        'This folder could not be found. It may have been moved or deleted.',
        describeFsError(error)
      )
    }
    throw new WorkspaceAccessError(
      'WORKSPACE_UNREADABLE',
      'This folder could not be accessed. Check permissions or the disk connection.',
      describeFsError(error)
    )
  }
  if (!rootInfo.isDirectory()) {
    throw new WorkspaceAccessError('WORKSPACE_NOT_DIRECTORY', 'The selected path is not a folder.')
  }

  const files: ScannedFile[] = []
  const issues: UserIssue[] = []
  let skippedDirectories = 0
  const stack: Array<{ abs: string; rel: string }> = [{ abs: root, rel: '' }]

  while (stack.length > 0) {
    const current = stack.pop()!
    let entries
    try {
      entries = await readdir(current.abs, { withFileTypes: true })
    } catch (error) {
      if (current.rel === '') {
        throw new WorkspaceAccessError(
          'WORKSPACE_UNREADABLE',
          'This folder could not be read. Check permissions.',
          describeFsError(error)
        )
      }
      skippedDirectories += 1
      issues.push({
        code: 'directory-unreadable',
        message: 'A subfolder could not be read and was skipped.',
        detail: describeFsError(error),
        path: current.rel
      })
      continue
    }

    entries.sort((a, b) => directoryCollator.compare(a.name, b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === '.svn') continue
        stack.push({
          abs: join(current.abs, entry.name),
          rel: current.rel ? `${current.rel}/${entry.name}` : entry.name
        })
        continue
      }
      if (!entry.isFile() || !isExcelFileName(entry.name)) continue

      const absolutePath = join(current.abs, entry.name)
      try {
        const info = await stat(absolutePath)
        const relativePath = toPortableRelative(root, absolutePath)
        const directory = relativePath.includes('/')
          ? relativePath.slice(0, relativePath.lastIndexOf('/'))
          : ''
        files.push({
          id: workbookIdForPath(relativePath),
          absolutePath,
          relativePath,
          directory,
          name: entry.name,
          size: info.size,
          mtimeMs: info.mtimeMs,
          fingerprint: fingerprintFor(info.size, info.mtimeMs)
        })
      } catch (error) {
        issues.push({
          code: 'file-stat-failed',
          message: 'An Excel file could not be inspected and was skipped.',
          detail: describeFsError(error),
          path: toPortableRelative(root, absolutePath)
        })
      }
    }
  }

  files.sort(compareFiles)
  return { root, files, issues, skippedDirectories }
}
