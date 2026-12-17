import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { tableId } from '../shared/text.ts'
import { describe, rowsQuery, valuesQuery } from './filters.ts'
import { indexCatalog } from './model.ts'
import type { Filter, Rule, Sort } from './types.ts'

const field = (name: string, type: string, pk = false) => ({
  name,
  type,
  pk,
  required: pk,
  filled: null,
  editable: false
})

const { tables } = indexCatalog(
  {
    key: 'test',
    name: 'Test',
    engine: 'SQLite',
    sample: false,
    clusters: null,
    tables: [
      {
        id: tableId(null, 'items'),
        schema: null,
        name: 'items',
        view: false,
        fields: [field('id', 'integer', true), field('name', 'text'), field('price', 'real'), field('loose', 'any')],
        rows: null,
        bytes: null
      }
    ],
    links: []
  },
  null
)
const items = tables[0] ?? assert.fail()

const db = new DatabaseSync(':memory:')
db.exec(`
  CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, price REAL, loose);
  INSERT INTO items VALUES (1, 'Apple', 9, 5), (2, 'apple pie', 10.5, '5'), (3, '', 100, NULL), (4, NULL, NULL, 'x'), (5, '50%_off', 2, 'y')`)

function ids(filters: Filter[], sort?: Sort) {
  const { sql, params } = rowsQuery('SQLite', items, { filters, sort }, 0)
  return db
    .prepare(sql)
    .all(...params)
    .map(row => row.id)
}
const by = (column: string, rule: Rule, ...values: string[]) => ids([{ column, rule, values }])

test('each rule finds its rows, and a negative rule keeps the blanks', () => {
  assert.deepEqual(by('name', 'only', 'Apple', ''), [1, 3, 4])
  assert.deepEqual(by('name', 'except', 'Apple'), [2, 3, 4, 5])
  assert.deepEqual(by('name', 'except', 'Apple', ''), [2, 5])
  assert.deepEqual(by('name', 'empty', ''), [3, 4])
  assert.deepEqual(by('name', 'filled', ''), [1, 2, 5])
  assert.deepEqual(by('name', 'contains', 'APPLE'), [1, 2])
  assert.deepEqual(by('name', 'contains', '%_'), [5])
  assert.deepEqual(by('name', 'lacks', 'apple'), [3, 4, 5])
  assert.deepEqual(by('name', 'starts', 'apple '), [2])
  assert.deepEqual(by('name', 'ends', 'PIE'), [2])
  assert.deepEqual(by('name', 'is', 'Apple'), [1])
  assert.deepEqual(by('name', 'not', 'Apple'), [2, 3, 4, 5])
  assert.deepEqual(by('loose', 'only', '5'), [1, 2])
})

test('numbers compare as numbers', () => {
  assert.deepEqual(by('price', 'more', '9'), [2, 3])
  assert.deepEqual(by('price', 'least', '9'), [1, 2, 3])
  assert.deepEqual(by('price', 'less', '9'), [5])
  assert.deepEqual(by('price', 'most', '9'), [1, 5])
  assert.deepEqual(by('price', 'between', '9', '10.5'), [1, 2])
})

test('filters add up and a sort keeps the blanks last', () => {
  assert.deepEqual(
    ids([
      { column: 'name', rule: 'contains', values: ['apple'] },
      { column: 'price', rule: 'more', values: ['9'] }
    ]),
    [2]
  )
  assert.deepEqual(ids([], { column: 'price', desc: false }), [5, 1, 2, 3, 4])
  assert.deepEqual(ids([], { column: 'price', desc: true }), [3, 2, 1, 5, 4])
})

const values = (others: Filter[], term: string) => {
  const { sql, params } = valuesQuery('SQLite', items, 'name', others, term)
  return db
    .prepare(sql)
    .all(...params)
    .flatMap(row => Object.values(row))
}

test('the value list follows the other filters and the search', () => {
  assert.deepEqual(values([], ''), [null, '', '50%_off', 'Apple', 'apple pie'])
  assert.deepEqual(values([{ column: 'price', rule: 'more', values: ['9'] }], ''), ['', 'apple pie'])
  assert.deepEqual(values([], 'pie'), ['apple pie'])
})

test('describes a filter in words', () => {
  assert.equal(describe({ column: 'name', rule: 'only', values: ['a', ''] }), 'name = a, (Blanks)')
  assert.equal(describe({ column: 'name', rule: 'empty', values: [''] }), 'name: is empty')
  assert.equal(describe({ column: 'price', rule: 'between', values: ['1', '2'] }), 'price: is between 1 and 2')
})
