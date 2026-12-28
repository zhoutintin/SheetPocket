import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

/**
 * Reads legacy cell comments (Excel Notes) from one worksheet of an xlsx/xlsm
 * package. Calamine does not expose comments, so the small comments XML part
 * is read directly from the ZIP package.
 *
 * Returns a map keyed by `${row}:${col}` (1-based) to the comment text.
 * Unsupported formats and packages without comments return an empty map.
 */
export function readSheetComments(filePath: string, sheetIndex: number): Map<string, string> {
  const lowerPath = filePath.toLowerCase()
  if (!lowerPath.endsWith('.xlsx') && !lowerPath.endsWith('.xlsm')) return new Map()
  const data = new Uint8Array(readFileSync(filePath))

  // Find the workbook part through the package relationships, falling back to
  // the conventional path when the root relationships are absent.
  let workbookPath = 'xl/workbook.xml'
  const rootRelsXml = readEntry(data, '_rels/.rels')
  if (rootRelsXml) {
    const officeDocument = findRelationship(rootRelsXml, (type) =>
      type.toLowerCase().endsWith('/officedocument')
    )
    const target = officeDocument?.get('target')
    if (target) workbookPath = resolvePackagePath('', target)
  }
  const workbookXml = readEntry(data, workbookPath)
  if (!workbookXml) return new Map()

  const sheetTags = workbookXml.match(/<(?:[\w.-]+:)?sheet\b[^>]*>/g) ?? []
  const sheetTag = sheetTags[sheetIndex]
  if (!sheetTag) return new Map()
  const sheetAttributes = parseAttributes(sheetTag)
  const relationshipId =
    [...sheetAttributes.entries()].find(
      ([key]) => key.includes(':') && key.slice(key.lastIndexOf(':') + 1).toLowerCase() === 'id'
    )?.[1] ?? sheetAttributes.get('id')
  if (!relationshipId) return new Map()

  const workbookDir = posix.dirname(workbookPath)
  const workbookBase = posix.basename(workbookPath)
  const workbookRelsPath = posix.join(workbookDir, '_rels', `${workbookBase}.rels`)
  const workbookRelsXml = readEntry(data, workbookRelsPath)
  if (!workbookRelsXml) return new Map()
  const sheetRelationship = findRelationship(
    workbookRelsXml,
    (type) => type.toLowerCase().endsWith('/worksheet'),
    'id',
    relationshipId
  )
  const sheetTarget = sheetRelationship?.get('target')
  if (!sheetTarget) return new Map()
  const sheetPath = resolvePackagePath(workbookDir, sheetTarget)
  const sheetDir = posix.dirname(sheetPath)
  const sheetBase = posix.basename(sheetPath)
  const sheetRelsPath = posix.join(sheetDir, '_rels', `${sheetBase}.rels`)
  const sheetRelsXml = readEntry(data, sheetRelsPath)
  if (!sheetRelsXml) return new Map()

  const comments = new Map<string, string>()
  // Threaded comments first: newer Excel also writes a legacy projection with
  // a "[线程批注]" boilerplate prefix, so the threaded text wins for that cell.
  for (const relationship of findRelationships(sheetRelsXml, (type) =>
    type.toLowerCase().endsWith('/threadedcomment')
  )) {
    const target = relationship.get('target')
    if (!target) continue
    const xml = readEntry(data, resolvePackagePath(sheetDir, target))
    if (!xml) continue
    for (const [key, text] of parseThreadedCommentsXml(xml)) comments.set(key, text)
  }
  for (const relationship of findRelationships(sheetRelsXml, (type) =>
    type.toLowerCase().endsWith('/comments')
  )) {
    const target = relationship.get('target')
    if (!target) continue
    const xml = readEntry(data, resolvePackagePath(sheetDir, target))
    if (!xml) continue
    for (const [key, text] of parseCommentsXml(xml)) {
      if (!comments.has(key)) comments.set(key, text)
    }
  }
  return comments
}

function readEntry(data: Uint8Array, name: string): string | null {
  const wanted = name.toLowerCase()
  const entries = unzipSync(data, {
    filter: (file) => file.name.toLowerCase() === wanted
  })
  const key = Object.keys(entries).find((candidate) => candidate.toLowerCase() === wanted)
  return key ? strFromU8(entries[key]!) : null
}

function resolvePackagePath(baseDir: string, target: string): string {
  const normalizedTarget = target.replace(/\\/g, '/')
  if (normalizedTarget.startsWith('/')) {
    return posix.normalize(normalizedTarget).replace(/^\/+/, '')
  }
  return posix.normalize(posix.join(baseDir, normalizedTarget)).replace(/^\.\//, '')
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>()
  const pattern = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  for (const match of tag.matchAll(pattern)) {
    attributes.set(match[1]!, decodeXml(match[2] ?? match[3] ?? ''))
  }
  return attributes
}

function findRelationship(
  xml: string,
  typeMatches: (type: string) => boolean,
  attribute: 'type' | 'id' = 'type',
  equals?: string
): Map<string, string> | null {
  return (
    findRelationships(xml, typeMatches).find(
      (attributes) =>
        attribute === 'type' || attributes.get('id') === equals
    ) ?? null
  )
}

function findRelationships(
  xml: string,
  typeMatches: (type: string) => boolean
): Array<Map<string, string>> {
  const matches: Array<Map<string, string>> = []
  const pattern = /<(?:[\w.-]+:)?Relationship\b[^>]*>/g
  for (const match of xml.matchAll(pattern)) {
    const attributes = parseAttributes(match[0])
    const type = attributes.get('Type')
    if (!type || !typeMatches(type)) continue
    const lowered = new Map<string, string>()
    for (const [key, entryValue] of attributes) lowered.set(key.toLowerCase(), entryValue)
    matches.push(lowered)
  }
  return matches
}

function parseCommentsXml(xml: string): Map<string, string> {
  const comments = new Map<string, string>()
  const pattern = /<(?:[\w.-]+:)?comment\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?comment>/g
  for (const match of xml.matchAll(pattern)) {
    const attributes = parseAttributes(match[1] ?? '')
    const ref = attributes.get('ref')
    if (!ref) continue
    const key = cellRefKey(ref)
    if (!key) continue
    const text = extractCommentText(match[2] ?? '')
    if (text.trim()) comments.set(key, text.trim())
  }
  return comments
}

function parseThreadedCommentsXml(xml: string): Map<string, string> {
  const roots = new Map<string, string>()
  const replies = new Map<string, string[]>()
  const pattern =
    /<(?:[\w.-]+:)?threadedComment\b([^>]*)>([\s\S]*?)<\/(?:[\w.-]+:)?threadedComment>/g
  for (const match of xml.matchAll(pattern)) {
    const attributes = parseAttributes(match[1] ?? '')
    const ref = attributes.get('ref')
    if (!ref) continue
    const key = cellRefKey(ref)
    if (!key) continue
    const text = extractTextFromElement(match[2] ?? '', 'text')
    if (!text.trim()) continue
    const parentId = [...attributes.entries()].find(
      ([name]) => name.toLowerCase() === 'parentid'
    )?.[1]
    if (parentId) {
      const list = replies.get(key)
      if (list) list.push(text)
      else replies.set(key, [text])
    } else if (!roots.has(key)) {
      roots.set(key, text)
    }
  }
  const comments = new Map<string, string>()
  for (const key of new Set([...roots.keys(), ...replies.keys()])) {
    const parts = [...(roots.has(key) ? [roots.get(key)!] : []), ...(replies.get(key) ?? [])]
    if (parts.length > 0) comments.set(key, parts.join('\n\n'))
  }
  return comments
}

function extractTextFromElement(fragment: string, elementName: string): string {
  const pattern = new RegExp(
    `<(?:[\\w.-]+:)?${elementName}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${elementName}>`
  )
  const match = pattern.exec(fragment)
  if (!match) return ''
  const inner = match[1] ?? ''
  if (/<(?:[\w.-]+:)?t\b/.test(inner)) return extractCommentText(inner)
  return decodeXml(inner.replace(/<[^>]*>/g, ''))
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
}

function cellRefKey(ref: string): string | null {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim())
  if (!match) return null
  let column = 0
  for (const character of match[1]!.toUpperCase()) {
    column = column * 26 + character.charCodeAt(0) - 64
  }
  return `${Number(match[2])}:${column}`
}

function extractCommentText(fragment: string): string {
  // Ignore phonetic runs (rPh) that are sometimes added by Excel for furigana.
  const withoutPhonetic = fragment.replace(
    /<(?:[\w.-]+:)?rPh\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?rPh>/g,
    ''
  )
  const parts: string[] = []
  const pattern = /<(?:[\w.-]+:)?t\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?t>/g
  for (const match of withoutPhonetic.matchAll(pattern)) {
    parts.push(decodeXml(match[1] ?? ''))
  }
  return parts.join('').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

function decodeXml(value: string): string {
  return value.replace(
    /&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
    (entity, body: string) => {
      const name = body.toLowerCase()
      if (name === 'amp') return '&'
      if (name === 'lt') return '<'
      if (name === 'gt') return '>'
      if (name === 'quot') return '"'
      if (name === 'apos') return "'"
      if (name.startsWith('#x')) {
        const code = Number.parseInt(name.slice(2), 16)
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity
      }
      if (name.startsWith('#')) {
        const code = Number.parseInt(name.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : entity
      }
      return entity
    }
  )
}
