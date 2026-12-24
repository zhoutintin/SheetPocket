export function columnLabel(column: number): string {
  if (!Number.isFinite(column) || column < 1) return ''
  let value = Math.floor(column)
  let label = ''
  while (value > 0) {
    value -= 1
    label = String.fromCharCode(65 + (value % 26)) + label
    value = Math.floor(value / 26)
  }
  return label
}

export function cellAddress(row: number, column: number): string {
  return `${columnLabel(column)}${row}`
}
