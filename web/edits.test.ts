import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tableId } from '../shared/text.ts'
import { applyEdits, plan, type Change } from './edits.ts'
import type { Field, Table } from './types.ts'

const field = (name: string, options: Partial<Field> = {}): Field => ({
  name,
  type: 'text',
  pk: false,
  required: false,
  filled: null,
  editable: true,
  fk: false,
  ref: false,
  ...options
})

const table: Table = {
  id: tableId(null, 'people'),
  schema: null,
  name: 'people',
  label: 'people',
  view: false,
  rows: null,
  bytes: null,
  index: 0,
  estimated: false,
  links: [],
  group: null,
  fields: [field('id', { pk: true, required: true }), field('name'), field('code', { editable: false })]
}
const columns = ['id', 'name', 'code']
const rows = [
  ['1', 'Ann', 'a'],
  ['2', null, 'b']
]
const step = (...changes: Change[]) => plan(table, columns, rows, changes)

test('one step changes each row by its key, and undo brings every value back', () => {
  const { redo, undo } = step(
    { row: 0, column: 0, value: '9' },
    { row: 0, column: 1, value: '' },
    { row: 1, column: 1, value: 'Bo' }
  )
  assert.deepEqual(redo, [
    {
      key: [{ column: 'id', value: '1' }],
      set: [
        { column: 'id', value: '9' },
        { column: 'name', value: null }
      ]
    },
    { key: [{ column: 'id', value: '2' }], set: [{ column: 'name', value: 'Bo' }] }
  ])
  const changed = applyEdits(columns, rows, redo)
  assert.deepEqual(changed, [
    ['9', null, 'a'],
    ['2', 'Bo', 'b']
  ])
  assert.deepEqual(applyEdits(columns, changed, undo), rows)
})

test('cells that keep their value are left out', () => {
  assert.deepEqual(step({ row: 0, column: 2, value: 'a' }, { row: 1, column: 1, value: '' }).redo, [])
})

test('a locked column or a cell outside the page stops the whole step', () => {
  assert.throws(() => step({ row: 0, column: 1, value: 'x' }, { row: 0, column: 2, value: 'x' }), /cannot edit "code"/)
  assert.throws(() => step({ row: 2, column: 1, value: 'x' }), /past the last row/)
  assert.throws(() => step({ row: 0, column: 3, value: 'x' }), /past the last row/)
})
