import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  isExcelFileName,
  scanWorkspace,
  WorkspaceAccessError
} from '../src/main/workspace/scanner'

const tempRoots: string[] = []

afterEach(async () => {
  for (const root of tempRoots.splice(0)) {
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }).catch(
      () => undefined
    )
  }
})

async function makeTree(): Promise<string> {
  const raw = await mkdtemp(join(tmpdir(), 'sheetpocket-scan-'))
  const root = await realpath(raw)
  tempRoots.push(root)
  await mkdir(join(root, '地区', '华南'), { recursive: true })
  await mkdir(join(root, '.hidden-dir'), { recursive: true })
  await mkdir(join(root, '.git'), { recursive: true })
  await mkdir(join(root, '.svn'), { recursive: true })
  await writeFile(join(root, 'root.XLSX'), 'x')
  await writeFile(join(root, '地区', '华东.xlsm'), 'x')
  await writeFile(join(root, '地区', '华南', 'South Data.xlsb'), 'x')
  await writeFile(join(root, '.hidden-dir', 'hidden.xls'), 'x')
  await writeFile(join(root, '~$lock.xlsx'), 'x')
  await writeFile(join(root, 'notes.txt'), 'x')
  await writeFile(join(root, '.git', 'metadata.xlsx'), 'x')
  await writeFile(join(root, '.svn', 'metadata.xlsx'), 'x')
  return root
}

describe('scanner', () => {
  it('recognizes supported extensions case-insensitively and ignores lock files', () => {
    expect(isExcelFileName('book.xlsx')).toBe(true)
    expect(isExcelFileName('BOOK.XLSM')).toBe(true)
    expect(isExcelFileName('book.XLSB')).toBe(true)
    expect(isExcelFileName('book.xls')).toBe(true)
    expect(isExcelFileName('~$book.xlsx')).toBe(false)
    expect(isExcelFileName('book.xlsx.tmp')).toBe(false)
    expect(isExcelFileName('book.csv')).toBe(false)
  })

  it('recurses through real directories, preserving hidden folders but skipping VCS metadata', async () => {
    const root = await makeTree()
    const scan = await scanWorkspace(root)
    const relatives = scan.files.map((file) => file.relativePath)
    expect([...relatives].sort()).toEqual([
      '.hidden-dir/hidden.xls',
      'root.XLSX',
      '地区/华东.xlsm',
      '地区/华南/South Data.xlsb'
    ].sort())
    expect(scan.skippedDirectories).toBe(0)
    expect(new Set(scan.files.map((file) => file.id)).size).toBe(4)
    expect(scan.files.find((file) => file.name === '华东.xlsm')?.directory).toBe('地区')
    expect(scan.files.find((file) => file.name === 'South Data.xlsb')?.directory).toBe(
      '地区/华南'
    )
    expect(relatives.some((path) => path.includes('.git'))).toBe(false)
    expect(relatives.some((path) => path.includes('.svn'))).toBe(false)
  })

  it('does not follow a directory junction and therefore cannot loop', async () => {
    const root = await makeTree()
    try {
      await symlink(root, join(root, '地区', 'loop'), 'junction')
    } catch {
      // Creating junctions may be unavailable on restricted test accounts.
      return
    }
    const scan = await scanWorkspace(root)
    expect(scan.files).toHaveLength(4)
    expect(scan.files.some((file) => file.relativePath.includes('loop'))).toBe(false)
  })

  it('returns clear access errors for missing paths and files', async () => {
    const root = await makeTree()
    await expect(scanWorkspace(join(root, 'missing'))).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
    await expect(scanWorkspace(join(root, 'notes.txt'))).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_DIRECTORY'
    })
    await expect(scanWorkspace(join(root, 'missing'))).rejects.toBeInstanceOf(
      WorkspaceAccessError
    )
  })
})
