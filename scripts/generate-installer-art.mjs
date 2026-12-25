import { writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const buildDir = join(root, 'build')

function bmpFromRgba(width, height, rgba) {
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const pixelSize = rowSize * height
  const file = Buffer.alloc(54 + pixelSize)
  file.write('BM', 0)
  file.writeUInt32LE(file.length, 2)
  file.writeUInt32LE(54, 10)
  file.writeUInt32LE(40, 14)
  file.writeInt32LE(width, 18)
  file.writeInt32LE(height, 22)
  file.writeUInt16LE(1, 26)
  file.writeUInt16LE(24, 28)
  file.writeUInt32LE(pixelSize, 34)
  for (let y = 0; y < height; y += 1) {
    const srcY = height - 1 - y
    for (let x = 0; x < width; x += 1) {
      const src = (srcY * width + x) * 4
      const dest = 54 + y * rowSize + x * 3
      file[dest] = rgba[src + 2]
      file[dest + 1] = rgba[src + 1]
      file[dest + 2] = rgba[src]
    }
  }
  return file
}

async function writeBmp(png, path) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  await writeFile(path, bmpFromRgba(info.width, info.height, data))
}

async function main() {
  // This machine renders the installer at 200% DPI, so the bitmaps are authored
  // at 2x. NSIS stretches them to the sidebar/header controls.
  const scale = 2
  const sideW = 164 * scale
  const sideH = 314 * scale
  const markSize = 96 * scale
  const mark = await sharp(join(buildDir, 'icon.svg'), { density: 384 })
    .resize(markSize, markSize)
    .png()
    .toBuffer()

  const sidebar = await sharp({
    create: {
      width: sideW,
      height: sideH,
      channels: 3,
      background: '#0D8C60'
    }
  })
    .composite([
      { input: mark, top: 42 * scale, left: 34 * scale },
      {
        input: Buffer.from(`
          <svg width="${sideW}" height="${sideH}" xmlns="http://www.w3.org/2000/svg">
            <text x="${sideW / 2}" y="${168 * scale}" text-anchor="middle" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="${20 * scale}" font-weight="700" fill="#FFFFFF">SheetPocket</text>
            <text x="${sideW / 2}" y="${194 * scale}" text-anchor="middle" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="${12 * scale}" fill="#E7F7EF">Spreadsheets at hand.</text>
          </svg>
        `),
        top: 0,
        left: 0
      }
    ])
    .png()
    .toBuffer()

  const headW = 150 * scale
  const headH = 57 * scale
  const headerMark = await sharp(join(buildDir, 'icon.svg'), { density: 384 })
    .resize(40 * scale, 40 * scale)
    .png()
    .toBuffer()

  const header = await sharp({
    create: {
      width: headW,
      height: headH,
      channels: 3,
      background: '#FFFFFF'
    }
  })
    .composite([
      { input: headerMark, top: 8 * scale, left: 8 * scale },
      {
        input: Buffer.from(`
          <svg width="${headW}" height="${headH}" xmlns="http://www.w3.org/2000/svg">
            <text x="${56 * scale}" y="${35 * scale}" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="${16 * scale}" font-weight="700" fill="#17231C">SheetPocket</text>
          </svg>
        `),
        top: 0,
        left: 0
      }
    ])
    .png()
    .toBuffer()

  await writeBmp(sidebar, join(buildDir, 'installerSidebar.bmp'))
  await writeBmp(header, join(buildDir, 'installerHeader.bmp'))
  await writeFile(join(root, '.tools', 'installerSidebar.png'), sidebar)
  await writeFile(join(root, '.tools', 'installerHeader.png'), header)
  console.log('Wrote installerSidebar.bmp and installerHeader.bmp')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
