import { getLocale, t } from './i18n'

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
}

export function formatNumber(value: number): string {
  const locale = getLocale() === 'zh' ? 'zh-CN' : 'en-US'
  return new Intl.NumberFormat(locale).format(Math.max(0, Math.round(value)))
}

export function formatModified(mtimeMs: number): string {
  const date = new Date(mtimeMs)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const locale = getLocale() === 'zh' ? 'zh-CN' : 'en-US'
  return new Intl.DateTimeFormat(locale, {
    ...(sameYear ? {} : { year: 'numeric' }),
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(date)
}

export function formatDirectory(directory: string): string {
  if (!directory) return t('root')
  return directory
    .split('/')
    .filter(Boolean)
    .join(' / ')
}

export function pluralSheets(count: number): string {
  if (getLocale() === 'zh') return `${formatNumber(count)} ${t('sheets')}`
  return count === 1 ? `1 ${t('sheet')}` : `${formatNumber(count)} ${t('sheets')}`
}

export function pluralWorkbooks(count: number): string {
  if (getLocale() === 'zh') return `${formatNumber(count)} ${t('workbooks')}`
  return `${formatNumber(count)} ${count === 1 ? t('workbook') : t('workbooks')}`
}

export function visibilityLabel(visibility: string): string {
  if (visibility === 'veryHidden') return t('veryHidden')
  if (visibility === 'hidden') return t('hidden')
  return ''
}

export function normalizeDisplayText(text: string): string {
  return text.replace(/\s+/g, ' ')
}
