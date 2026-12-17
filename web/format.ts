import type { Table } from './types.ts'

export const textOf = (value: unknown) => (value === null ? '' : String(value))

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const full = new Intl.NumberFormat('en-US')
const share = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'] as const

export const number = (value: number) => full.format(value)
export const short = (value: number) => compact.format(value)
export const percent = (value: number) => share.format(value)
export const plural = (value: number, noun: string) => number(value) + ' ' + noun + (value === 1 ? '' : 's')

export const rowCount = ({ rows, estimated }: Table) => (rows === null ? '—' : (estimated ? '≈' : '') + number(rows))

export function size(bytes: number | null) {
  if (bytes === null) return '—'
  const power = Math.min(units.length - 1, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)))
  return Number((bytes / 1024 ** power).toFixed(1)) + ' ' + units[power]
}

export const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value))
