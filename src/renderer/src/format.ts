export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

const numberFormatter = new Intl.NumberFormat('en-US')

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.max(0, Math.round(value)))
}

export function formatModified(mtimeMs: number): string {
  const date = new Date(mtimeMs)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  return new Intl.DateTimeFormat('en-US', {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date)
}

export function formatDirectory(directory: string): string {
  if (!directory) return 'Root'
  return directory
    .split('/')
    .filter(Boolean)
    .join(' / ')
}

export function pluralSheets(count: number): string {
  return count === 1 ? '1 sheet' : `${formatNumber(count)} sheets`
}

export function visibilityLabel(visibility: string): string {
  if (visibility === 'veryHidden') return 'Very hidden'
  if (visibility === 'hidden') return 'Hidden'
  return ''
}

export function normalizeDisplayText(text: string): string {
  return text.replace(/\s+/g, ' ')
}
