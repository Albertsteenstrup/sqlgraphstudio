import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { CatalogTable, ClusterSpec } from '../shared/schema.ts'
import { tableId } from '../shared/text.ts'
import { clusterSpec, readClusters, schemaText } from './clusters.ts'
import { indexCatalog } from './model.ts'

const entry = (schema: string | null, name: string): CatalogTable => ({
  id: tableId(schema, name),
  schema,
  name,
  view: name === 'report',
  fields: [{ name: 'id', type: 'integer', pk: true, required: true, filled: 1 }],
  rows: 1,
  bytes: 1
})

const index = (tables: CatalogTable[], clusters: ClusterSpec | null) =>
  indexCatalog(
    {
      key: 'test',
      name: 'Test',
      engine: 'SQLite',
      sample: false,
      clusters: null,
      tables,
      links: tables.slice(1, 2).map(({ id }) => ({ from: id, to: id, keys: ['id'], target: ['id'] }))
    },
    { clusters, schemas: [...new Set(tables.map(t => t.schema ?? ''))] }
  )

const plain = (names: string[], clusters: ClusterSpec | null = null) =>
  index(
    names.map(name => entry(null, name)),
    clusters
  )

const numbered = <T>(count: number, name: (i: number) => T) => Array.from({ length: count }, (_, i) => name(i))

const summary = ({ groups }: ReturnType<typeof index>) => groups.map(g => [g.label, g.tables.length, g.tone, g.named])

test('follows a spec and keeps the rest together', () => {
  const spec = [
    { label: 'Other tables', tables: ['b', 'gone', 'a'] },
    { label: 'Empty', tables: ['gone'] },
    { label: 'Second', tables: ['a', 'c'] }
  ]
  const db = plain(['a', 'b', 'c', 'd', 'report'], spec)
  assert.deepEqual(summary(db), [
    ['Other tables', 2, 'teal', true],
    ['Second', 1, 'blue', true],
    ['Other tables 2', 1, 'plain', false]
  ])
  assert.deepEqual(
    db.tables.map(t => t.group?.label),
    ['Other tables', 'Other tables', 'Second', 'Other tables 2', undefined]
  )
  assert.deepEqual(clusterSpec(db.groups), [
    { label: 'Other tables', tables: ['b', 'a'] },
    { label: 'Second', tables: ['c'] }
  ])
  assert.deepEqual(plain(['a', 'b'], []).groups, [])
})

test('groups a large catalog by the first word', () => {
  const names = [
    ...numbered(12, i => `contract_${i}`),
    'contracts',
    ...numbered(9, i => `VendorPart${i}`),
    ...numbered(5, i => `status-${i}`),
    'one_a',
    'two',
    'one_b',
    '_'
  ]
  assert.deepEqual(summary(plain(names)), [
    ['Contract', 13, 'teal', true],
    ['Vendor', 9, 'blue', true],
    ['Status', 5, 'grape', true],
    ['Other tables', 4, 'plain', false]
  ])
  assert.deepEqual(plain(names.slice(0, 30)).groups, [])
  assert.deepEqual(plain(numbered(40, i => `app_${i}`)).groups, [])
})

test('groups the smaller schemas by their name and keeps labels unique', () => {
  const tables = [
    ...numbered(28, i => entry('public', `audit_${i}`)),
    entry('audit', 'log'),
    entry('audit', 'entry'),
    entry('auth', 'users')
  ]
  const db = index(tables, null)
  assert.deepEqual(summary(db), [
    ['Audit', 28, 'teal', true],
    ['audit 2', 2, 'blue', true],
    ['auth', 1, 'grape', true]
  ])
  const spec = clusterSpec(db.groups)
  assert.deepEqual(spec[2], { label: 'auth', tables: [['auth', 'users']] })
  assert.deepEqual(readClusters(db.tables, JSON.stringify(spec)), spec)
})

test('explains what is wrong with cluster text', () => {
  const { tables } = plain(['a', 'b', 'report'])
  const read = (value: unknown) => () => readClusters(tables, JSON.stringify(value))
  assert.throws(() => readClusters(tables, '[{'), /not valid JSON/)
  assert.throws(read([{ label: ' ', tables: ['a'] }]), /Cluster 1: Give each cluster a name/)
  assert.throws(read([{ label: 'A', tables: [] }]), /Cluster 1: Add a table/)
  assert.throws(read({}), /expected array/)
  assert.throws(
    read([
      { label: 'A', tables: ['a'] },
      { label: 'a ', tables: ['b'] }
    ]),
    /"a" is used for two clusters/
  )
  assert.throws(read([{ label: 'A', tables: ['nope'] }]), /no table "nope"/)
  assert.throws(read([{ label: 'A', tables: ['report'] }]), /no table "report"/)
  assert.throws(read([{ label: 'A', tables: ['a', 'a'] }]), /"a" is listed twice/)
  assert.deepEqual(readClusters(tables, '[]'), [])
})

test('describes the schema with names only', () => {
  assert.deepEqual(JSON.parse(schemaText(plain(['a', 'b', 'report']).tables)), [
    { table: 'a', columns: ['id'], primaryKey: ['id'], references: [] },
    { table: 'b', columns: ['id'], primaryKey: ['id'], references: [{ keys: ['id'], table: 'b', target: ['id'] }] }
  ])
})
