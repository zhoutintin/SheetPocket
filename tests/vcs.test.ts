import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { afterAll, describe, expect, it } from 'vitest'
import { VcsService } from '../src/main/vcs/VcsService'

const run = promisify(execFile)
const root = resolve(import.meta.dirname, '..')

function findTool(exeName: string, extras: Array<string | undefined>): string | null {
  const pathDirs = (process.env.PATH ?? process.env.Path ?? '').split(delimiter)
  const candidates = [...extras, ...pathDirs.map((directory) => join(directory, exeName))]
  return candidates.find((candidate) => candidate && existsSync(candidate)) ?? null
}

const gitExe =
  findTool('git.exe', [
    process.env.SHEETPOCKET_GIT_PATH,
    'C:\\Program Files\\Git\\cmd\\git.exe',
    join(root, 'resources', 'vcs', 'git', 'cmd', 'git.exe')
  ]) ?? 'git.exe'
const svnExe = findTool('svn.exe', [
  process.env.SHEETPOCKET_SVN_PATH,
  'C:\\Program Files\\TortoiseSVN\\bin\\svn.exe',
  'C:\\Program Files\\SlikSvn\\bin\\svn.exe',
  join(root, 'resources', 'vcs', 'svn', 'bin', 'svn.exe')
])
const svnAdminExe = findTool('svnadmin.exe', [
  svnExe ? join(svnExe, '..', 'svnadmin.exe') : undefined,
  join(root, 'resources', 'vcs', 'svn', 'bin', 'svnadmin.exe')
])
const svnAvailable = Boolean(svnExe && svnAdminExe)

function createService(): VcsService {
  return new VcsService({
    env: {
      SHEETPOCKET_GIT_PATH: gitExe,
      ...(svnExe ? { SHEETPOCKET_SVN_PATH: svnExe } : {})
    }
  })
}

const tempRoots: string[] = []

async function tempDir(prefix: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), prefix))
  const canonical = await realpath(directory)
  tempRoots.push(canonical)
  return canonical
}

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await run(
    gitExe,
    ['-c', 'user.name=SheetPocket Test', '-c', 'user.email=test@sheetpocket.local', ...args],
    {
      cwd,
      env: {
        ...process.env,
        LC_ALL: 'C',
        GIT_TERMINAL_PROMPT: '0'
      },
      windowsHide: true
    }
  )
  return result.stdout
}

async function svn(args: string[]): Promise<string> {
  const result = await run(
    svnExe!,
    ['--non-interactive', ...args],
    {
      env: { ...process.env, LC_ALL: 'C' },
      windowsHide: true
    }
  )
  return result.stdout
}

async function createGitFixture(): Promise<{
  directory: string
  bare: string
  seed: string
  work: string
  service: VcsService
}> {
  const directory = await tempDir('sheetpocket-git-')
  const bare = join(directory, 'remote.git')
  const seed = join(directory, 'seed')
  const work = join(directory, 'work')
  await mkdir(bare)
  await git(directory, ['init', '--bare', '--initial-branch=main', bare])
  await mkdir(seed)
  await git(seed, ['init', '--initial-branch=main'])
  await git(seed, ['remote', 'add', 'origin', bare])
  await git(seed, ['config', 'user.name', 'SheetPocket Test'])
  await git(seed, ['config', 'user.email', 'test@sheetpocket.local'])
  await writeFile(join(seed, 'book.txt'), 'version one\n')
  await git(seed, ['add', 'book.txt'])
  await git(seed, ['commit', '-m', 'seed'])
  await git(seed, ['push', '-u', 'origin', 'main'])
  await git(directory, ['clone', bare, work])
  await git(work, ['config', 'user.name', 'SheetPocket Test'])
  await git(work, ['config', 'user.email', 'test@sheetpocket.local'])
  const service = createService()
  return { directory, bare, seed, work, service }
}

async function pushGitChange(seed: string, path: string, content: string): Promise<void> {
  await writeFile(join(seed, path), content)
  await git(seed, ['add', path])
  await git(seed, ['commit', '-m', `change ${path}`])
  await git(seed, ['push'])
}

async function createSvnFixture(): Promise<{
  directory: string
  url: string
  seed: string
  work: string
  service: VcsService
}> {
  const directory = await tempDir('sheetpocket-svn-')
  const repo = join(directory, 'repo')
  const seed = join(directory, 'seed')
  const work = join(directory, 'work')
  await run(svnAdminExe!, ['create', repo], { windowsHide: true })
  const url = pathToFileURL(repo).href
  await svn(['checkout', url, seed])
  await writeFile(join(seed, 'sheet.txt'), 'first\nsecond\nthird\n')
  await svn(['add', join(seed, 'sheet.txt')])
  await svn(['commit', '-m', 'seed', seed])
  await svn(['checkout', url, work])
  const service = createService()
  return { directory, url, seed, work, service }
}

function listener() {
  const events: string[] = []
  return {
    events,
    onProgress: (event: { phase: string; message: string }) => events.push(event.phase)
  }
}

afterAll(async () => {
  for (const directory of tempRoots) {
    await rm(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 }).catch(
      () => undefined
    )
  }
})

describe('VcsService / Git', () => {
  it('detects installed runtimes and a ready Git working tree', async () => {
    const { work, service } = await createGitFixture()
    const detection = await service.detect(work)
    expect(detection.runtimes.git.available).toBe(true)
    expect(detection.runtimes.svn.available).toBe(svnAvailable)
    const target = detection.targets.find((candidate) => candidate.kind === 'git')
    expect(target?.state).toBe('ready')
    expect(target?.branch).toBe('main')
    expect(target?.upstream).toBe('origin/main')
    expect(target?.repoRoot.toLowerCase()).toBe(work.toLowerCase())
  })

  it('fast-forwards, reports up-to-date and never runs on a plain folder', async () => {
    const { seed, work, service } = await createGitFixture()
    const plain = await tempDir('sheetpocket-plain-')
    const plainDetection = await service.detect(plain)
    expect(plainDetection.targets).toHaveLength(0)
    const blocked = await service.update({
      kind: 'git',
      root: plain,
      runId: 'plain',
      ...listener()
    })
    expect(blocked.code).toBe('blocked')
    expect(blocked.ok).toBe(false)

    await pushGitChange(seed, 'update.xlsx', 'remote change')
    const first = await service.update({
      kind: 'git',
      root: work,
      runId: 'first',
      ...listener()
    })
    expect(first.ok).toBe(true)
    expect(first.code).toBe('updated')
    expect(first.filesChanged).toBeGreaterThanOrEqual(1)
    expect(first.commitsBehind).toBe(1)
    await expect(run(gitExe, ['-C', work, 'show', 'HEAD:update.xlsx'])).resolves.toBeTruthy()

    const second = await service.update({
      kind: 'git',
      root: work,
      runId: 'second',
      ...listener()
    })
    expect(second.ok).toBe(true)
    expect(second.code).toBe('up-to-date')
  })

  it('handles ahead, diverged, dirty-overwrite and detached states safely', async () => {
    const aheadFixture = await createGitFixture()
    await writeFile(join(aheadFixture.work, 'local.txt'), 'local')
    await git(aheadFixture.work, ['add', 'local.txt'])
    await git(aheadFixture.work, ['commit', '-m', 'local'])
    const ahead = await aheadFixture.service.update({
      kind: 'git',
      root: aheadFixture.work,
      runId: 'ahead',
      ...listener()
    })
    expect(ahead.ok).toBe(true)
    expect(ahead.code).toBe('ahead')
    expect(ahead.commitsAhead).toBe(1)

    const divergedFixture = await createGitFixture()
    await writeFile(join(divergedFixture.work, 'local.txt'), 'local')
    await git(divergedFixture.work, ['add', 'local.txt'])
    await git(divergedFixture.work, ['commit', '-m', 'local'])
    await pushGitChange(divergedFixture.seed, 'remote.txt', 'remote')
    const diverged = await divergedFixture.service.update({
      kind: 'git',
      root: divergedFixture.work,
      runId: 'diverged',
      ...listener()
    })
    expect(diverged.ok).toBe(false)
    expect(diverged.code).toBe('diverged')

    const dirtyFixture = await createGitFixture()
    await writeFile(join(dirtyFixture.work, 'book.txt'), 'my unsaved local edit\n')
    await pushGitChange(dirtyFixture.seed, 'book.txt', 'remote replacement\n')
    const dirty = await dirtyFixture.service.update({
      kind: 'git',
      root: dirtyFixture.work,
      runId: 'dirty',
      ...listener()
    })
    expect(dirty.ok).toBe(false)
    expect(dirty.code).toBe('blocked')
    const { readFile } = await import('node:fs/promises')
    expect(await readFile(join(dirtyFixture.work, 'book.txt'), 'utf8')).toBe(
      'my unsaved local edit\n'
    )

    const detachedFixture = await createGitFixture()
    await git(detachedFixture.work, ['checkout', '--detach', 'HEAD'])
    const detection = await detachedFixture.service.detect(detachedFixture.work)
    expect(detection.targets[0]?.state).toBe('blocked')
    const detached = await detachedFixture.service.update({
      kind: 'git',
      root: detachedFixture.work,
      runId: 'detached',
      ...listener()
    })
    expect(detached.code).toBe('blocked')
  })

  it('updates the whole repository when the selected folder is a subdirectory', async () => {
    const { work, seed, service } = await createGitFixture()
    const subfolder = join(work, 'nested')
    await mkdir(subfolder)
    await pushGitChange(seed, 'incoming.txt', 'incoming')
    const result = await service.update({
      kind: 'git',
      root: subfolder,
      runId: 'scope',
      ...listener()
    })
    expect(result.ok).toBe(true)
    expect(result.code).toBe('updated')
    expect(result.repoRoot?.toLowerCase()).toBe(work.toLowerCase())
    const { readFile } = await import('node:fs/promises')
    expect(await readFile(join(work, 'incoming.txt'), 'utf8')).toBe('incoming')
  })

  it('honors an already-aborted signal without touching the working tree', async () => {
    const { work, service } = await createGitFixture()
    const abort = new AbortController()
    abort.abort()
    const result = await service.update({
      kind: 'git',
      root: work,
      runId: 'aborted',
      signal: abort.signal,
      ...listener()
    })
    expect(result.code).toBe('cancelled')
    expect(result.ok).toBe(false)
  })

  it('blocks a branch without a configured upstream', async () => {
    const { work, service } = await createGitFixture()
    await git(work, ['branch', '--unset-upstream'])
    const detection = await service.detect(work)
    const target = detection.targets.find((candidate) => candidate.kind === 'git')
    expect(target?.state).toBe('blocked')
    expect(target?.blockedReason).toContain('upstream')
    const result = await service.update({
      kind: 'git',
      root: work,
      runId: 'no-upstream',
      ...listener()
    })
    expect(result.ok).toBe(false)
    expect(result.code).toBe('blocked')
  })
})

describe.skipIf(!svnAvailable)('VcsService / SVN', () => {
  it('updates a working copy, reports up-to-date, and updates from a subdirectory', async () => {
    const { url, seed, work, service } = await createSvnFixture()
    const detection = await service.detect(work)
    const target = detection.targets.find((candidate) => candidate.kind === 'svn')
    expect(target?.state).toBe('ready')
    expect(target?.repoRoot.toLowerCase()).toBe(work.toLowerCase())
    expect(target?.upstream?.toLowerCase()).toContain('file:')

    await writeFile(join(seed, 'incoming.txt'), 'hello svn\n')
    await svn(['add', join(seed, 'incoming.txt')])
    await svn(['commit', '-m', 'incoming', seed])
    const updated = await service.update({
      kind: 'svn',
      root: work,
      runId: 'svn-update',
      ...listener()
    })
    expect(updated.ok).toBe(true)
    expect(updated.code).toBe('updated')
    const { readFile } = await import('node:fs/promises')
    expect(await readFile(join(work, 'incoming.txt'), 'utf8')).toContain('hello svn')

    const current = await service.update({
      kind: 'svn',
      root: work,
      runId: 'svn-current',
      ...listener()
    })
    expect(current.ok).toBe(true)
    expect(current.code).toBe('up-to-date')

    const subdirectory = join(work, 'nested')
    await mkdir(subdirectory)
    await writeFile(join(seed, 'nested-update.txt'), 'from nested folder\n')
    await svn(['add', join(seed, 'nested-update.txt')])
    await svn(['commit', '-m', 'nested update', seed])
    const fromSubdirectory = await service.update({
      kind: 'svn',
      root: subdirectory,
      runId: 'svn-scope',
      ...listener()
    })
    expect(fromSubdirectory.ok).toBe(true)
    expect(fromSubdirectory.code).toBe('updated')
    expect(fromSubdirectory.repoRoot?.toLowerCase()).toBe(work.toLowerCase())
    expect(fromSubdirectory.upstream?.toLowerCase()).toBe(url.toLowerCase())
    expect(await readFile(join(work, 'nested-update.txt'), 'utf8')).toContain('from nested folder')
  })

  it('leaves SVN conflicts in place and reports their files', async () => {
    const { seed, work, service } = await createSvnFixture()
    await writeFile(join(seed, 'sheet.txt'), 'first\nseed remote change\nthird\n')
    await svn(['commit', '-m', 'remote edit', seed])
    await writeFile(join(work, 'sheet.txt'), 'first\nmy local change\nthird\n')
    const result = await service.update({
      kind: 'svn',
      root: work,
      runId: 'svn-conflict',
      ...listener()
    })
    expect(result.ok).toBe(false)
    expect(result.code).toBe('conflict')
    expect(result.conflicts.length).toBeGreaterThan(0)
    expect(result.conflicts.join(' ').toLowerCase()).toContain('sheet.txt')
  })
})
