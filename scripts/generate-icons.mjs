// Renders the single SVG master into all icon formats used by Electron and
// electron-builder. The ICO container embeds PNG entries (Vista+).
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const buildDir = join(root, 'build')
const sizes = [16, 24, 32, 48, 64, 128, 256, 512]

function packIco(entries) {
  const headerSize = 6 + entries.length * 16
  const header = Buffer.alloc(headerSize)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  let offset = headerSize
  entries.forEach((entry, index) => {
    const base = 6 + index * 16
    header.writeUInt8(entry.size === 256 ? 0 : entry.size, base)
    header.writeUInt8(entry.size === 256 ? 0 : entry.size, base + 1)
    header.writeUInt8(0, base + 2)
    header.writeUInt8(0, base + 3)
    header.writeUInt16LE(1, base + 4)
    header.writeUInt16LE(32, base + 6)
    header.writeUInt32LE(entry.png.length, base + 8)
    header.writeUInt32LE(offset, base + 12)
    offset += entry.png.length
  })
  return Buffer.concat([header, ...entries.map((entry) => entry.png)])
}

async function main() {
  const svg = await readFile(join(buildDir, 'icon.svg'))
  await mkdir(join(buildDir, 'icons'), { recursive: true })
  await mkdir(join(root, 'resources'), { recursive: true })
  const entries = []
  for (const size of sizes) {
    const png = await sharp(svg, { density: 384 })
      .resize(size, size)
      .png({ compressionLevel: 9 })
      .toBuffer()
    await writeFile(join(buildDir, 'icons', `icon-${size}.png`), png)
    if (size <= 256) entries.push({ size, png })
    if (size === 512) await copyFile(join(buildDir, 'icons', `icon-${size}.png`), join(buildDir, 'icon.png'))
    if (size === 256) await copyFile(join(buildDir, 'icons', `icon-${size}.png`), join(root, 'resources', 'icon.png'))
  }
  await writeFile(join(buildDir, 'icon.ico'), packIco(entries))
  console.log(`Generated ${sizes.length} PNG sizes and build/icon.ico`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
