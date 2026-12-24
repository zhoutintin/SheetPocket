export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

const numberFormatter = new Intl.NumberFormat('zh-CN')

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.max(0, Math.round(value)))
}

export function formatModified(mtimeMs: number): string {
  const date = new Date(mtimeMs)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const parts = new Intl.DateTimeFormat('zh-CN', {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? ''
  return `${sameYear ? '' : `${get('year')}年`}${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`
}

export function formatDirectory(directory: string): string {
  if (!directory) return '根目录'
  return directory
    .split('/')
    .filter(Boolean)
    .join(' / ')
}

export function pluralSheets(count: number): string {
  return `${formatNumber(count)} 张子表`
}

export function visibilityLabel(visibility: string): string {
  if (visibility === 'veryHidden') return '深度隐藏'
  if (visibility === 'hidden') return '隐藏'
  return ''
}

export function normalizeDisplayText(text: string): string {
  return text.replace(/\s+/g, ' ')
}
