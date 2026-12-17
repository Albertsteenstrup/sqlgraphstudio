import { quote } from '../shared/text.ts'
import type { Edge, Table } from './types.ts'

export const previewSQL = (table: Table): string => `SELECT *\nFROM ${table.id}\nLIMIT 100`

const aliasOf = (position: number) => 'abcdefghijklmnopqrstuvwxyz'[position] ?? `t${position}`

function columnsOf(table: Table, position: number) {
  const fields = [...table.fields.filter(f => f.pk), ...table.fields.filter(f => !f.pk && !f.fk)]
  return fields.slice(0, 4).map(f => `${aliasOf(position)}.${quote(f.name)} AS ${quote(`${table.label}_${f.name}`)}`)
}

function joinStep({ other, keys, target }: Edge, position: number) {
  const [left, right] = [aliasOf(position), aliasOf(position + 1)]
  const pairs = keys.map((key, i) => `${left}.${quote(key)} = ${right}.${quote(target[i] ?? key)}`)
  return `JOIN ${other.id} AS ${right} ON ${pairs.join(' AND ')}`
}

export function joinSQL(start: Table, path: readonly Edge[]): string {
  const columns = [start, ...path.map(edge => edge.other)].flatMap(columnsOf)
  const select = columns.length ? `SELECT\n  ${columns.join(',\n  ')}` : 'SELECT *'
  return [select, `FROM ${start.id} AS a`, ...path.map(joinStep), 'LIMIT 100'].join('\n')
}
