import { access, stat } from 'node:fs/promises'
import { constants as fsConstants, realpathSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import type {
  VcsDetection,
  VcsKind,
  VcsProblem,
  VcsProgressEvent,
  VcsRuntimeInfo,
  VcsTarget,
  VcsUpdateCode,
  VcsUpdateResult
} from '@shared/types'
import { runProcess, stripTerminalControl, type RunProcessResult } from './processRunner'

const LOCAL_TIMEOUT_MS = 30_000
const FETCH_TIMEOUT_MS = 10 * 60_000
const UPDATE_TIMEOUT_MS = 10 * 60_000

export interface VcsServiceOptions {
  resourcesDir: string
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
}

export interface VcsUpdateContext {
  kind: VcsKind
  root: string
  confirmed?: boolean
  runId: string
  signal?: AbortSignal
  onProgress?: (event: VcsProgressEvent) => void
}

interface RuntimeDetails {
  info: VcsRuntimeInfo
  executable: string | null
}

function baseResult(kind: VcsKind): VcsUpdateResult {
  return {
    ok: false,
    code: 'failed',
    kind,
    message: '更新没有完成。',
    detail: null,
    repoRoot: null,
    branch: null,
    upstream: null,
    filesChanged: null,
    commitsBehind: null,
    commitsAhead: null,
    conflicts: []
  }
}

function oneLine(text: string): string {
  return text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? ''
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);/g, (_match, decimal: string) =>
      String.fromCodePoint(parseInt(decimal, 10))
    )
    .replace(/&amp;/g, '&')
}

function parseSvnConflicts(xml: string): string[] {
  const conflicts: string[] = []
  const entryPattern = /<entry\b([^>]*)>([\s\S]*?)<\/entry>/g
  let match: RegExpExecArray | null
  while ((match = entryPattern.exec(xml)) !== null) {
    const attributes = match[1] ?? ''
    const body = match[2] ?? ''
    const itemConflict = /<wc-status\b[^>]*\bitem="(?:conflicted|tree-conflicted)"/.test(body)
    const treeConflict = /\btree-conflicted="true"/.test(body)
    if (!itemConflict && !treeConflict) continue
    const pathMatch = /\bpath="([^"]*)"/.exec(attributes)
    if (pathMatch?.[1]) conflicts.push(decodeXml(pathMatch[1]))
  }
  return [...new Set(conflicts)]
}

function maskSecrets(text: string): string {
  return text
    .replace(
      /\b(https?|svn\+ssh|svn|ssh):\/\/([^/\s:@]+)(?::[^@\s/]*)?@/gi,
      '$1://***@'
    )
    .replace(/([?&](?:token|access_token|password|passwd|pwd)=)[^&\s]+/gi, '$1***')
}

function cleanDetail(text: string, fallback = ''): string {
  const cleaned = maskSecrets(stripTerminalControl(text)).trim()
  const value = cleaned || fallback
  return value.length > 12_000 ? value.slice(0, 12_000) + '\n…' : value
}

function classifyGitFailure(stderr: string): { code: VcsUpdateCode; message: string } {
  const lower = stderr.toLowerCase()
  if (
    /authentication failed|could not read username|terminal prompts disabled|could not read password|support for password authentication was removed|permission denied \(publickey\)|repository not found|invalid username or password|http basic: access denied|\b401\b|\b403\b/.test(
      lower
    )
  ) {
    return {
      code: 'blocked',
      message:
        '远程仓库需要登录或当前凭据已失效。请先在系统 Git 客户端中完成一次登录，再回来重试；SheetPocket 不会收集或保存密码。'
    }
  }
  if (
    /could not resolve host|failed to connect|connection timed out|connection reset|unable to access|network is unreachable|could not read from remote repository|the remote end hung up|ssl|proxy/.test(
      lower
    )
  ) {
    return { code: 'failed', message: '无法连接远程仓库，请检查网络或代理设置后重试。' }
  }
  if (/index\.lock|another git process/.test(lower)) {
    return {
      code: 'blocked',
      message: '另一个 Git 操作正在进行。请等它结束后再试一次。'
    }
  }
  return { code: 'failed', message: 'Git 更新没有完成。可以展开技术详情查看原因。' }
}

function classifySvnFailure(stderr: string): { code: VcsUpdateCode; message: string } {
  const lower = stderr.toLowerCase()
  if (
    /authentication failed|authorization failed|could not authenticate|e170001|e215004|username or password/.test(
      lower
    )
  ) {
    return {
      code: 'blocked',
      message:
        '远程 SVN 仓库需要登录或当前凭据已失效。请先在原 SVN 客户端中完成一次登录，再回来重试；SheetPocket 不会收集或保存密码。'
    }
  }
  if (
    /unable to connect|could not resolve|connection timed out|connection refused|e170013|e175002|e175012|ssl|proxy/.test(
      lower
    )
  ) {
    return { code: 'failed', message: '无法连接 SVN 服务器，请检查网络或代理设置后重试。' }
  }
  if (/working copy locked|e155004|run 'svn cleanup'|run .*cleanup/.test(lower)) {
    return {
      code: 'blocked',
      message: '这个 SVN 工作副本被锁定。请先在原 SVN 客户端中完成或清理未结束的操作，再回来重试。'
    }
  }
  return { code: 'failed', message: 'SVN 更新没有完成。可以展开技术详情查看原因。' }
}

export class VcsService {
  private readonly env: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  private readonly runtimes = new Map<VcsKind, RuntimeDetails>()
  private readonly runtimeJobs = new Map<VcsKind, Promise<RuntimeDetails>>()
  private activeUpdate = false

  constructor(private readonly options: VcsServiceOptions) {
    this.env = { ...process.env, ...(options.env ?? {}) }
    this.platform = options.platform ?? process.platform
  }

  private environmentFor(kind: VcsKind, executable: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...this.env }
    const extraDirs: string[] = []
    const exeDir = dirname(executable)
    const gitRoot = resolve(exeDir, '..')
    if (kind === 'git') {
      extraDirs.push(
        join(gitRoot, 'cmd'),
        join(gitRoot, 'mingw64', 'bin'),
        join(gitRoot, 'ucrt64', 'bin'),
        join(gitRoot, 'usr', 'bin')
      )
    } else {
      extraDirs.push(exeDir)
    }
    for (const key of Object.keys(env)) {
      if (key.toLowerCase() === 'path') delete env[key]
    }
    const inherited = this.env.PATH ?? this.env.Path ?? ''
    env.PATH = [...extraDirs, inherited].filter(Boolean).join(delimiter)
    env.LC_ALL = 'C'
    env.LANG = 'C'
    env.LANGUAGE = 'en'
    env.GIT_TERMINAL_PROMPT = '0'
    env.GCM_INTERACTIVE = 'never'
    return env
  }

  private async isFile(candidate: string): Promise<boolean> {
    try {
      const info = await stat(candidate)
      if (!info.isFile()) return false
      await access(candidate, this.platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK)
      return true
    } catch {
      return false
    }
  }

  private candidates(kind: VcsKind): string[] {
    const candidates: string[] = []
    const override =
      this.env[kind === 'git' ? 'SHEETPOCKET_GIT_PATH' : 'SHEETPOCKET_SVN_PATH']
    if (override) candidates.push(override)

    if (kind === 'git') {
      if (this.platform === 'win32') {
        candidates.push(
          join(this.options.resourcesDir, 'git', 'cmd', 'git.exe'),
          'C:\\Program Files\\Git\\cmd\\git.exe',
          'C:\\Program Files\\Git\\bin\\git.exe',
          this.env.LOCALAPPDATA
            ? join(this.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe')
            : ''
        )
      } else {
        candidates.push(join(this.options.resourcesDir, 'git', 'cmd', 'git'))
      }
    } else if (this.platform === 'win32') {
      candidates.push(
        join(this.options.resourcesDir, 'svn', 'bin', 'svn.exe'),
        'C:\\Program Files\\TortoiseSVN\\bin\\svn.exe',
        'C:\\Program Files\\SlikSvn\\bin\\svn.exe',
        'C:\\Program Files\\VisualSVN Server\\bin\\svn.exe'
      )
    } else {
      candidates.push(join(this.options.resourcesDir, 'svn', 'bin', 'svn'))
    }

    const pathValue = this.env.PATH ?? this.env.Path ?? ''
    for (const directory of pathValue.split(delimiter)) {
      if (!directory) continue
      candidates.push(join(directory, kind === 'git' ? 'git.exe' : 'svn.exe'))
    }
    return [...new Set(candidates.filter(Boolean))]
  }

  private async probeRuntime(kind: VcsKind, executable: string): Promise<RuntimeDetails> {
    const result = await runProcess(
      executable,
      kind === 'git' ? ['--version'] : ['--version', '--quiet'],
      {
        env: this.environmentFor(kind, executable),
        timeoutMs: 10_000
      }
    )
    if (result.code !== 0 || result.error) {
      return {
        info: { available: false, path: null, version: null },
        executable: null
      }
    }
    const versionText = oneLine(result.stdout) || oneLine(result.stderr)
    return {
      info: {
        available: true,
        path: executable,
        version: versionText || null
      },
      executable
    }
  }

  async getRuntime(kind: VcsKind): Promise<RuntimeDetails> {
    const cached = this.runtimes.get(kind)
    if (cached) return cached
    const existingJob = this.runtimeJobs.get(kind)
    if (existingJob) return existingJob
    const job = (async () => {
      for (const candidate of this.candidates(kind)) {
        if (!(await this.isFile(candidate))) continue
        const probed = await this.probeRuntime(kind, candidate)
        if (probed.info.available) {
          this.runtimes.set(kind, probed)
          return probed
        }
      }
      const missing: RuntimeDetails = {
        info: { available: false, path: null, version: null },
        executable: null
      }
      this.runtimes.set(kind, missing)
      return missing
    })()
    this.runtimeJobs.set(kind, job)
    try {
      return await job
    } finally {
      this.runtimeJobs.delete(kind)
    }
  }

  private async hasMarker(root: string, kind: VcsKind): Promise<boolean> {
    const marker = kind === 'git' ? '.git' : '.svn'
    let directory = resolve(root)
    for (let depth = 0; depth < 128; depth += 1) {
      try {
        await access(join(directory, marker))
        return true
      } catch {
        const parent = dirname(directory)
        if (parent === directory) return false
        directory = parent
      }
    }
    return false
  }

  private async findMarkerAncestor(root: string, kind: VcsKind): Promise<string | null> {
    const marker = kind === 'git' ? '.git' : '.svn'
    let directory = resolve(root)
    for (let depth = 0; depth < 128; depth += 1) {
      try {
        await access(join(directory, marker))
        return directory
      } catch {
        const parent = dirname(directory)
        if (parent === directory) return null
        directory = parent
      }
    }
    return null
  }

  private blockedTarget(
    kind: VcsKind,
    root: string,
    repoRoot: string,
    reason: string,
    detail: string | null = null
  ): VcsTarget {
    return {
      kind,
      repoRoot,
      branch: null,
      upstream: null,
      state: 'blocked',
      blockedReason: reason,
      blockedDetail: detail,
      needsScopeConfirmation: !this.samePath(repoRoot, root)
    }
  }

  private samePath(a: string, b: string): boolean {
    const canonical = (value: string): string => {
      try {
        return realpathSync.native(value)
      } catch {
        return resolve(value)
      }
    }
    const left = canonical(a)
    const right = canonical(b)
    return this.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
  }

  private gitRun(
    executable: string,
    repoRoot: string,
    args: string[],
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<RunProcessResult> {
    return runProcess(executable, ['-C', repoRoot, ...args], {
      env: this.environmentFor('git', executable),
      timeoutMs: options.timeoutMs ?? LOCAL_TIMEOUT_MS,
      signal: options.signal
    })
  }

  private svnRun(
    executable: string,
    args: string[],
    options: { timeoutMs?: number; signal?: AbortSignal } = {}
  ): Promise<RunProcessResult> {
    return runProcess(executable, args, {
      env: this.environmentFor('svn', executable),
      timeoutMs: options.timeoutMs ?? LOCAL_TIMEOUT_MS,
      signal: options.signal
    })
  }

  private async readGitRefs(
    executable: string,
    repoRoot: string
  ): Promise<{ branch: string | null; upstream: string | null; branchDetail: string; upstreamDetail: string }> {
    const branchResult = await this.gitRun(executable, repoRoot, [
      'symbolic-ref',
      '--quiet',
      '--short',
      'HEAD'
    ])
    const branch = branchResult.code === 0 ? branchResult.stdout.trim() || null : null
    const upstreamResult = await this.gitRun(executable, repoRoot, [
      'rev-parse',
      '--abbrev-ref',
      '--symbolic-full-name',
      '@{u}'
    ])
    const upstream = upstreamResult.code === 0 ? upstreamResult.stdout.trim() || null : null
    return {
      branch,
      upstream,
      branchDetail: cleanDetail(branchResult.stderr),
      upstreamDetail: cleanDetail(upstreamResult.stderr)
    }
  }

  private async probeGit(
    root: string,
    runtime: RuntimeDetails
  ): Promise<{ targets: VcsTarget[]; problems: VcsProblem[] }> {
    const targets: VcsTarget[] = []
    const problems: VcsProblem[] = []
    if (!runtime.executable) {
      if (await this.hasMarker(root, 'git')) {
        targets.push(
          this.blockedTarget(
            'git',
            root,
            root,
            '这台电脑上没有可用的 Git 更新组件。请重新安装 SheetPocket。'
          )
        )
      }
      return { targets, problems }
    }

    const executable = runtime.executable
    const inside = await this.gitRun(executable, root, ['rev-parse', '--is-inside-work-tree'])
    if (inside.code !== 0 || inside.stdout.trim() !== 'true') {
      if (await this.hasMarker(root, 'git')) {
        problems.push({
          kind: 'git',
          message: '无法识别这个 Git 工作区。',
          detail: cleanDetail(inside.stderr || inside.stdout)
        })
      }
      return { targets, problems }
    }

    const top = await this.gitRun(executable, root, ['rev-parse', '--show-toplevel'])
    if (top.code !== 0 || !top.stdout.trim()) {
      problems.push({
        kind: 'git',
        message: '无法确定 Git 仓库的位置。',
        detail: cleanDetail(top.stderr)
      })
      return { targets, problems }
    }

    const repoRoot = resolve(top.stdout.trim())
    const refs = await this.readGitRefs(executable, repoRoot)
    let state: VcsTarget['state'] = 'ready'
    let blockedReason: string | null = null
    let blockedDetail: string | null = null
    if (!refs.branch) {
      state = 'blocked'
      blockedReason = '当前处于分离 HEAD 状态，不知道应该更新哪个分支。请先在 Git 客户端切回一个分支。'
      blockedDetail = refs.branchDetail || null
    } else if (!refs.upstream) {
      state = 'blocked'
      blockedReason = '当前分支还没有设置上游分支。请先在 Git 客户端为它设置上游（例如 origin/main）。'
      blockedDetail = refs.upstreamDetail || null
    }

    targets.push({
      kind: 'git',
      repoRoot,
      branch: refs.branch,
      upstream: refs.upstream,
      state,
      blockedReason,
      blockedDetail,
      needsScopeConfirmation: !this.samePath(repoRoot, root)
    })
    return { targets, problems }
  }

  private async probeSvn(
    root: string,
    runtime: RuntimeDetails
  ): Promise<{ targets: VcsTarget[]; problems: VcsProblem[] }> {
    const targets: VcsTarget[] = []
    const problems: VcsProblem[] = []
    if (!runtime.executable) {
      if (await this.hasMarker(root, 'svn')) {
        targets.push(
          this.blockedTarget(
            'svn',
            root,
            root,
            '这台电脑上没有可用的 SVN 更新组件。请重新安装 SheetPocket。'
          )
        )
      }
      return { targets, problems }
    }

    let info = await this.svnRun(runtime.executable, [
      'info',
      '--xml',
      '--non-interactive',
      root
    ])
    if (info.code !== 0) {
      // A newly created folder inside an SVN working copy is often not yet
      // versioned itself, so `svn info` rejects its direct path. Retry on the
      // nearest ancestor that owns the .svn metadata instead.
      const ancestor = await this.findMarkerAncestor(root, 'svn')
      if (ancestor) {
        const ancestorInfo = await this.svnRun(runtime.executable, [
          'info',
          '--xml',
          '--non-interactive',
          ancestor
        ])
        if (ancestorInfo.code === 0) info = ancestorInfo
      }
    }
    if (info.code !== 0) {
      if (await this.hasMarker(root, 'svn')) {
        problems.push({
          kind: 'svn',
          message: '无法识别这个 SVN 工作副本。',
          detail: cleanDetail(info.stderr || info.stdout)
        })
      }
      return { targets, problems }
    }

    const wcRootMatch = /<wcroot-abspath>([\s\S]*?)<\/wcroot-abspath>/.exec(info.stdout)
    const urlMatch = /<url>([\s\S]*?)<\/url>/.exec(info.stdout)
    if (!wcRootMatch?.[1] || !urlMatch?.[1]) {
      problems.push({
        kind: 'svn',
        message: 'SVN 工作副本的信息不完整。',
        detail: cleanDetail(info.stdout)
      })
      return { targets, problems }
    }
    const repoRoot = resolve(decodeXml(wcRootMatch[1].trim()))
    targets.push({
      kind: 'svn',
      repoRoot,
      branch: null,
      upstream: decodeXml(urlMatch[1].trim()),
      state: 'ready',
      blockedReason: null,
      blockedDetail: null,
      needsScopeConfirmation: !this.samePath(repoRoot, root)
    })
    return { targets, problems }
  }

  async detect(rootInput: string): Promise<VcsDetection> {
    const root = rootInput ? resolve(rootInput) : ''
    const [gitRuntime, svnRuntime] = await Promise.all([
      this.getRuntime('git'),
      this.getRuntime('svn')
    ])
    const targets: VcsTarget[] = []
    const problems: VcsProblem[] = []
    if (root) {
      const [gitProbe, svnProbe] = await Promise.all([
        this.probeGit(root, gitRuntime),
        this.probeSvn(root, svnRuntime)
      ])
      targets.push(...gitProbe.targets, ...svnProbe.targets)
      problems.push(...gitProbe.problems, ...svnProbe.problems)
    }
    return {
      targets,
      problems,
      runtimes: {
        git: gitRuntime.info,
        svn: svnRuntime.info
      },
      checkedAt: Date.now()
    }
  }

  private emit(
    context: VcsUpdateContext,
    phase: VcsProgressEvent['phase'],
    message: string
  ): void {
    context.onProgress?.({
      runId: context.runId,
      kind: context.kind,
      phase,
      message
    })
  }

  private withTarget(
    result: VcsUpdateResult,
    target: VcsTarget | null,
    patch: Partial<VcsUpdateResult>
  ): VcsUpdateResult {
    return {
      ...result,
      repoRoot: target?.repoRoot ?? result.repoRoot,
      branch: target?.branch ?? result.branch,
      upstream: target?.upstream ?? result.upstream,
      ...patch
    }
  }

  async update(context: VcsUpdateContext): Promise<VcsUpdateResult> {
    const empty = baseResult(context.kind)
    if (this.activeUpdate) {
      return { ...empty, code: 'busy', message: '已经有一个更新正在进行，请等它结束。' }
    }
    this.activeUpdate = true
    try {
      if (!context.root) {
        return { ...empty, code: 'blocked', message: '请先选择一个文件夹。' }
      }
      if (context.signal?.aborted) {
        return { ...empty, code: 'cancelled', message: '更新已取消，没有改动工作区。' }
      }

      this.emit(context, 'preflight', '正在确认工作区和版本库…')
      const detection = await this.detect(context.root)
      const target = detection.targets.find((candidate) => candidate.kind === context.kind) ?? null
      if (!target) {
        return {
          ...empty,
          code: 'blocked',
          message:
            context.kind === 'git'
              ? '当前文件夹没有检测到 Git 工作区。它应该是一个已经克隆好的 Git 仓库（或仓库内的文件夹）。'
              : '当前文件夹没有检测到 SVN 工作副本。它应该是一个已经检出好的 SVN 目录。'
        }
      }
      if (target.state === 'blocked') {
        return this.withTarget(empty, target, {
          code: 'blocked',
          message: target.blockedReason ?? '更新条件不满足。',
          detail: target.blockedDetail
        })
      }
      if (target.needsScopeConfirmation && !context.confirmed) {
        return this.withTarget(empty, target, {
          code: 'needs-confirmation',
          message: `所选文件夹位于仓库的子目录中。继续会更新整个${context.kind === 'git' ? ' Git 仓库' : ' SVN 工作副本'}。`,
          detail: '请确认更新范围后再继续。'
        })
      }
      if (context.signal?.aborted) {
        return this.withTarget(empty, target, {
          code: 'cancelled',
          message: '更新已取消，没有改动工作区。'
        })
      }

      const runtime = await this.getRuntime(context.kind)
      if (!runtime.executable) {
        return this.withTarget(empty, target, {
          code: 'blocked',
          message: `缺少 ${context.kind === 'git' ? 'Git' : 'SVN'} 更新组件。请重新安装 SheetPocket。`
        })
      }

      if (context.kind === 'git') {
        return await this.updateGit(context, target, runtime.executable)
      }
      return await this.updateSvn(context, target, runtime.executable)
    } finally {
      this.activeUpdate = false
    }
  }

  private async updateGit(
    context: VcsUpdateContext,
    initialTarget: VcsTarget,
    executable: string
  ): Promise<VcsUpdateResult> {
    const empty = baseResult('git')
    const target = { ...initialTarget }
    const repoRoot = target.repoRoot
    const apply = (patch: Partial<VcsUpdateResult>): VcsUpdateResult =>
      this.withTarget(empty, target, patch)

    this.emit(context, 'fetching', '正在获取远程最新信息…')
    const fetch = await this.gitRun(executable, repoRoot, ['fetch', '--prune'], {
      timeoutMs: FETCH_TIMEOUT_MS,
      signal: context.signal
    })
    if (fetch.canceled) {
      return apply({ code: 'cancelled', message: '更新已取消，没有改动工作区。' })
    }
    if (fetch.timedOut) {
      return apply({
        code: 'failed',
        message: '连接远程仓库超时，请检查网络或代理设置后重试。',
        detail: cleanDetail(fetch.stderr)
      })
    }
    if (fetch.code !== 0) {
      const classified = classifyGitFailure(fetch.stderr || fetch.error || '')
      return apply({
        code: classified.code,
        message: classified.message,
        detail: cleanDetail(fetch.stderr, fetch.error ?? '')
      })
    }
    if (context.signal?.aborted) {
      return apply({ code: 'cancelled', message: '更新已取消，没有改动工作区。' })
    }

    const refs = await this.readGitRefs(executable, repoRoot)
    target.branch = refs.branch
    target.upstream = refs.upstream
    if (!refs.branch) {
      return apply({
        code: 'blocked',
        message: '当前处于分离 HEAD 状态，不知道应该更新哪个分支。请先在 Git 客户端切回一个分支。',
        detail: refs.branchDetail || null
      })
    }
    if (!refs.upstream) {
      return apply({
        code: 'blocked',
        message: '当前分支还没有设置上游分支。请先在 Git 客户端为它设置上游（例如 origin/main）。',
        detail: refs.upstreamDetail || null
      })
    }

    this.emit(context, 'comparing', '正在比较本地和远程分支…')
    const compare = await this.gitRun(executable, repoRoot, [
      'rev-list',
      '--left-right',
      '--count',
      'HEAD...@{u}'
    ])
    if (compare.code !== 0) {
      return apply({
        code: 'failed',
        message: '无法比较本地和远程分支。',
        detail: cleanDetail(compare.stderr)
      })
    }
    const counts = compare.stdout.trim().split(/\s+/).map(Number)
    const ahead = counts[0]
    const behind = counts[1]
    if (ahead === undefined || behind === undefined || !Number.isFinite(ahead) || !Number.isFinite(behind)) {
      return apply({
        code: 'failed',
        message: 'Git 返回了无法理解的比较结果。',
        detail: cleanDetail(compare.stdout)
      })
    }

    if (behind === 0 && ahead === 0) {
      return apply({
        ok: true,
        code: 'up-to-date',
        message: '已经是最新的，不需要更新。',
        commitsAhead: 0,
        commitsBehind: 0
      })
    }
    if (behind === 0) {
      return apply({
        ok: true,
        code: 'ahead',
        message: `本地有 ${ahead} 个提交尚未推送，目前无需更新。`,
        commitsAhead: ahead,
        commitsBehind: 0
      })
    }
    if (ahead > 0) {
      return apply({
        code: 'diverged',
        message: '本地分支和远程分支已经分叉，无法安全快进。请先在 Git 客户端处理合并或变基。',
        commitsAhead: ahead,
        commitsBehind: behind
      })
    }
    if (context.signal?.aborted) {
      return apply({ code: 'cancelled', message: '更新已取消，没有改动工作区。' })
    }

    const oldHeadResult = await this.gitRun(executable, repoRoot, ['rev-parse', 'HEAD'])
    const oldHead = oldHeadResult.code === 0 ? oldHeadResult.stdout.trim() : null
    this.emit(context, 'updating', `正在快进到最新版本（${behind} 个提交）…`)
    const merge = await this.gitRun(executable, repoRoot, ['merge', '--ff-only', '@{u}'], {
      timeoutMs: UPDATE_TIMEOUT_MS
    })
    if (merge.timedOut) {
      return apply({
        code: 'failed',
        message: 'Git 更新超时。请稍后刷新查看工作区状态。',
        detail: cleanDetail(merge.stderr)
      })
    }
    if (merge.code !== 0) {
      const stderr = merge.stderr || merge.error || ''
      const lower = stderr.toLowerCase()
      if (
        /local changes|would be overwritten|untracked working tree files|please commit your changes|stash them before you merge/.test(
          lower
        )
      ) {
        return apply({
          code: 'blocked',
          message: '工作区有未提交的修改，更新已暂停，没有覆盖任何本地内容。请先提交或暂存这些修改。',
          detail: cleanDetail(stderr)
        })
      }
      if (/not possible to fast-forward|diverging|not something we can merge/.test(lower)) {
        return apply({
          code: 'diverged',
          message: '本地分支和远程分支已经分叉，无法安全快进。请先在 Git 客户端处理合并或变基。',
          detail: cleanDetail(stderr)
        })
      }
      const classified = classifyGitFailure(stderr)
      return apply({
        code: classified.code,
        message: classified.message,
        detail: cleanDetail(stderr)
      })
    }

    let filesChanged: number | null = null
    const newHeadResult = await this.gitRun(executable, repoRoot, ['rev-parse', 'HEAD'])
    const newHead = newHeadResult.code === 0 ? newHeadResult.stdout.trim() : null
    if (oldHead && newHead && oldHead !== newHead) {
      const diff = await this.gitRun(executable, repoRoot, [
        'diff',
        '--name-only',
        oldHead,
        newHead
      ])
      if (diff.code === 0) filesChanged = diff.stdout.trim().split(/\r?\n/).filter(Boolean).length
    }

    return apply({
      ok: true,
      code: 'updated',
      message:
        filesChanged !== null
          ? `已更新到最新版本，共变动 ${filesChanged} 个文件。表格列表会自动刷新。`
          : '已更新到最新版本。表格列表会自动刷新。',
      filesChanged,
      commitsBehind: behind,
      commitsAhead: 0
    })
  }

  private async updateSvn(
    context: VcsUpdateContext,
    target: VcsTarget,
    executable: string
  ): Promise<VcsUpdateResult> {
    const empty = baseResult('svn')
    const apply = (patch: Partial<VcsUpdateResult>): VcsUpdateResult =>
      this.withTarget(empty, target, patch)

    if (context.signal?.aborted) {
      return apply({ code: 'cancelled', message: '更新已取消，没有改动工作区。' })
    }
    // Do not forcibly kill svn update midway: cancellation is only offered
    // before this point. A timeout still bounds a stuck network operation.
    this.emit(context, 'updating', '正在从 SVN 获取更新…')
    const update = await this.svnRun(
      executable,
      ['update', '--non-interactive', '--accept', 'postpone', target.repoRoot],
      { timeoutMs: UPDATE_TIMEOUT_MS }
    )
    if (update.timedOut) {
      return apply({
        code: 'failed',
        message: 'SVN 更新超时。请检查网络，必要时在原 SVN 客户端中确认工作副本状态。',
        detail: cleanDetail(update.stderr)
      })
    }

    let conflicts: string[] = []
    if (!update.error || update.code !== null) {
      const status = await this.svnRun(executable, [
        'status',
        '--xml',
        '--non-interactive',
        target.repoRoot
      ])
      if (status.code === 0) conflicts = parseSvnConflicts(status.stdout)
    }
    if (conflicts.length > 0) {
      this.emit(context, 'conflicts', `发现 ${conflicts.length} 个冲突文件。`)
      return apply({
        code: 'conflict',
        message: `SVN 更新完成，但有 ${conflicts.length} 个文件发生冲突。请到原 SVN 客户端中处理；SheetPocket 没有改动这些冲突。`,
        detail: cleanDetail(update.stdout + '\n' + update.stderr),
        conflicts
      })
    }

    if (update.code !== 0) {
      if (update.error) {
        return apply({
          code: 'failed',
          message: '无法启动 SVN 更新组件。请重新安装 SheetPocket。',
          detail: update.error
        })
      }
      const classified = classifySvnFailure(update.stderr || update.stdout || '')
      return apply({
        code: classified.code,
        message: classified.message,
        detail: cleanDetail(update.stderr + '\n' + update.stdout)
      })
    }

    const changedLines = update.stdout
      .split(/\r?\n/)
      .filter((line) => /^[ADUGRC]\s{2,}/.test(line))
    const filesChanged = changedLines.length
    if (filesChanged === 0 && !/Updated to revision/i.test(update.stdout)) {
      return apply({
        ok: true,
        code: 'up-to-date',
        message: '已经是最新的，不需要更新。'
      })
    }
    this.emit(context, 'comparing', '正在确认更新结果…')
    return apply({
      ok: true,
      code: 'updated',
      message:
        filesChanged > 0
          ? `已更新到最新版本，共变动 ${filesChanged} 个文件。表格列表会自动刷新。`
          : '已更新到最新版本。表格列表会自动刷新。',
      filesChanged
    })
  }
}
