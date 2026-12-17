import type { RowEdit } from '../shared/schema.ts'
import { textOf } from './format.ts'
import type { Table } from './types.ts'

export type Change = { row: number; column: number; value: string }
export type Step = { redo: RowEdit[]; undo: RowEdit[] }

const stored = (value: unknown) => (value === null ? null : textOf(value))

export const matches = (columns: string[], row: unknown[], key: RowEdit['key']) =>
  key.every(({ column, value }) => stored(row[columns.indexOf(column)]) === value)

export const applyEdits = (columns: string[], rows: unknown[][], edits: RowEdit[]) =>
  edits.reduce(
    (now, { key, set }) =>
      now.map(row =>
        matches(columns, row, key)
          ? row.map((value, i) => {
              const cell = set.find(({ column }) => column === columns[i])
              return cell ? cell.value : value
            })
          : row
      ),
    rows
  )

export function plan(table: Table, columns: string[], rows: unknown[][], changes: Change[]): Step {
  const cells = changes.flatMap(({ row, column: position, value }) => {
    const source = rows[row]
    const field = table.fields.find(({ name }) => name === columns[position])
    if (!source || !field) throw new Error('The copied cells reach past the last row or column. Nothing was saved.')
    const before = stored(source[position])
    const after = value === '' && !field.required ? null : value
    if (after === before) return []
    if (!field.editable) throw new Error(`You cannot edit "${field.name}". Nothing was saved.`)
    return [{ source, column: field.name, before, after }]
  })
  const steps = [...Map.groupBy(cells, ({ source }) => source)].map(([source, members]) => {
    const key = table.fields
      .filter(({ pk }) => pk)
      .map(({ name }) => ({ column: name, value: stored(source[columns.indexOf(name)]) }))
    const set = members.map(({ column, after }) => ({ column, value: after }))
    return {
      redo: { key, set },
      undo: {
        key: key.map(cell => set.find(({ column }) => column === cell.column) ?? cell),
        set: members.map(({ column, before }) => ({ column, value: before }))
      }
    }
  })
  return { redo: steps.map(({ redo }) => redo), undo: steps.map(({ undo }) => undo) }
}
