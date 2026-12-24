// Rebuilds the Rust N-API addon and puts it where the app loads it.
// Works with a normal MSVC Rust toolchain. On this repository's GNU toolchain,
// local portable binutils and a dummy link archive are picked up from .tools;
// those are development-only and are never shipped to users.
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const home = process.env.USERPROFILE ?? process.env.HOME ?? ''
const cargoCandidates = [
  process.env.CARGO,
  join(home, '.cargo', 'bin', process.platform === 'win32' ? 'cargo.exe' : 'cargo'),
  'cargo'
].filter(Boolean)
const cargo = cargoCandidates.find((candidate) => candidate === 'cargo' || existsSync(candidate))

if (!cargo) {
  console.error('找不到 cargo。请先安装 Rust 工具链，再运行 native:build。')
  process.exit(1)
}

const env = { ...process.env }
const extraPath = [dirname(cargo)]
const selfContained = join(
  home,
  '.rustup',
  'toolchains',
  'stable-x86_64-pc-windows-gnu',
  'lib',
  'rustlib',
  'x86_64-pc-windows-gnu',
  'bin',
  'self-contained'
)
if (existsSync(selfContained)) extraPath.push(selfContained)
const binutils = join(root, '.tools', 'binutils', 'ucrt64', 'bin')
if (existsSync(binutils)) extraPath.push(binutils)
const libnode = join(root, '.tools', 'libnode')
if (existsSync(join(libnode, 'libnode.a'))) env.LIBNODE_PATH = libnode

for (const key of Object.keys(env)) {
  if (key.toLowerCase() === 'path') delete env[key]
}
env.PATH = [...extraPath, process.env.PATH ?? process.env.Path ?? ''].filter(Boolean).join(
  process.platform === 'win32' ? ';' : ':'
)

const result = spawnSync(
  cargo,
  ['build', '--release', '--manifest-path', join(root, 'native', 'Cargo.toml')],
  { stdio: 'inherit', env }
)
if (result.status !== 0) process.exit(result.status ?? 1)

const sourceCandidates =
  process.platform === 'win32'
    ? [join(root, 'native', 'target', 'release', 'sheetpocket_native.dll')]
    : process.platform === 'darwin'
      ? [join(root, 'native', 'target', 'release', 'libsheetpocket_native.dylib')]
      : [join(root, 'native', 'target', 'release', 'libsheetpocket_native.so')]
const source = sourceCandidates.find((candidate) => existsSync(candidate))
if (!source) {
  console.error('Rust 构建完成，但没有找到原生模块输出。')
  process.exit(1)
}
const destination = join(root, 'resources', 'native', 'sheetpocket_native.node')
await mkdir(dirname(destination), { recursive: true })
await copyFile(source, destination)
console.log(`Updated ${destination}`)
