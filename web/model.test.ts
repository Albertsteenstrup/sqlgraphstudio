import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import type { Catalog } from '../shared/schema.ts'
import { tableId } from '../shared/text.ts'
import { indexCatalog, mapLinks, neighbors, paths, search } from './model.ts'
import { joinSQL, previewSQL } from './sql.ts'
import type { Database, Edge, Table } from './types.ts'

type Link = [from: string, keys: string, to: string]

const split = (name: string): [string | null, string] => {
  const [first = '', second] = name.split('.')
  return second === undefined ? [null, first] : [first, second]
}

function database(
  names: string[],
  links: Link[],
  schemas: string[] | null = null,
  filled: Record<string, number> = {}
) {
  const catalog: Catalog = {
    key: 'test',
    name: 'Test',
    engine: 'PostgreSQL',
    sample: false,
    clusters: null,
    tables: names.map(name => {
      const keys = links.filter(([from]) => from === name).flatMap(([, held]) => held.split(','))
      return {
        id: tableId(...split(name)),
        schema: split(name)[0],
        name: split(name)[1],
        view: name.endsWith('_view'),
        fields: ['id', ...new Set(keys), 'title'].map(field => ({
          name: field,
          type: 'text',
          pk: field === 'id',
          required: false,
          filled: filled[field] ?? null,
          editable: false
        })),
        rows: 1,
        bytes: 1
      }
    }),
    links: links.map(([from, keys, to]) => ({
      from: tableId(...split(from)),
      to: tableId(...split(to)),
      keys: keys.split(','),
      target: keys.split(',').map((_, i) => (i ? 'title' : 'id'))
    }))
  }
  return indexCatalog(catalog, schemas)
}

function table(db: Database, label: string) {
  const found = db.byLabel.get(label)
  assert.ok(found, label)
  return found
}

const labels = (tables: readonly Table[]) => tables.map(t => t.label)
const stops = (path: readonly Edge[]) => path.map(edge => edge.other.label).join(' ')

test('indexes a link at both ends and a self link once', () => {
  const db = database(
    ['a', 'b'],
    [
      ['a', 'b_id,b_title', 'b'],
      ['a', 'parent_id', 'a']
    ],
    null,
    { b_id: 0.8, b_title: 0.4 }
  )
  const [link, self, ...more] = table(db, 'a').links
  assert.deepEqual(more, [])
  assert.deepEqual(
    [link?.keys, link?.target, link?.out, link?.filled],
    [['b_id', 'b_title'], ['id', 'title'], true, 0.4]
  )
  assert.deepEqual([self?.other.label, self?.out, self?.filled], ['a', true, null])
  const [back] = table(db, 'b').links
  assert.deepEqual(
    [back?.keys, back?.target, back?.out, back?.filled],
    [['id', 'title'], ['b_id', 'b_title'], false, 0.4]
  )
  assert.deepEqual(
    table(db, 'a').fields.map(f => [f.name, f.fk, f.ref]),
    [
      ['id', false, true],
      ['b_id', true, false],
      ['b_title', true, false],
      ['parent_id', true, false],
      ['title', false, false]
    ]
  )
})

test('shows public first and keeps links to hidden schemas', () => {
  const names = ['public.profiles', 'auth.users', 'auth.keys']
  const links: Link[] = [['public.profiles', 'user_id', 'auth.users']]
  const db = database(names, links)
  assert.deepEqual(labels(db.tables), ['profiles'])
  assert.deepEqual(stops(table(db, 'profiles').links), 'auth.users')
  assert.deepEqual(db.schemas, [
    { name: 'public', tables: 1, shown: true },
    { name: 'auth', tables: 2, shown: false }
  ])
  assert.deepEqual(labels(database(names, links, ['auth']).tables), ['auth.users', 'auth.keys'])
  assert.deepEqual(labels(database(names, links, ['gone']).tables), ['profiles'])
  assert.deepEqual(labels(database(['public.a_view', 'app.b'], []).tables), ['a_view', 'app.b'])
  assert.deepEqual(database(['a', 'b'], []).schemas, [])
})

test('ranks neighbours by their own links and gives each side one entry per table', () => {
  const { out, in: back } = neighbors(
    table(
      database(
        ['a', 'b', 'c', 'd', 'e'],
        [
          ['a', 'b_id', 'b'],
          ['a', 'b2_id', 'b'],
          ['a', 'd_id', 'd'],
          ['a', 'c_id', 'c'],
          ['a', 'a_id', 'a'],
          ['e', 'd_id', 'd'],
          ['d', 'a_id', 'a']
        ]
      ),
      'a'
    )
  )
  assert.deepEqual(
    out.map(n => [n.table.label, n.links.length]),
    [
      ['d', 1],
      ['b', 2],
      ['c', 1]
    ]
  )
  assert.deepEqual(
    back.map(n => n.table.label),
    ['d']
  )
})

test('counts links between units and keeps a hub out of the backbone', () => {
  const units = ['a', 'b', 'c', 'd', 'e', 'f']
  const pairs: Link[] = [
    ['a', 'b_id', 'b'],
    ['b', 'c_id', 'c'],
    ['c', 'a_id', 'a'],
    ['d', 'e_id', 'e'],
    ['e', 'f_id', 'f'],
    ['f', 'd_id', 'd']
  ]
  const db = database(
    [...units, 'hub'],
    [...pairs, ...units.map((name): Link => [name, 'hub_id', 'hub']), ['a', 'b2_id', 'b'], ['a', 'a_id', 'a']]
  )
  const links = mapLinks(db.tables.map(t => [t]))
  assert.deepEqual(links[0], { from: 0, to: 1, count: 2, strong: true })
  assert.equal(links.length, 12)
  assert.ok(links.filter(l => l.to !== 6).every(l => l.strong))
  assert.equal(links.filter(l => l.to === 6 && l.strong).length, 2)
  assert.deepEqual(mapLinks([db.tables]), [])
})

test('orders paths by length, then by how specific the tables between are', () => {
  const db = database(
    ['a', 'b', 'hub', 'pair', 'x', 'y', 'alone'],
    [
      ['a', 'b_id', 'b'],
      ['a', 'hub_id', 'hub'],
      ['b', 'hub_id', 'hub'],
      ['x', 'hub_id', 'hub'],
      ['pair', 'a_id', 'a'],
      ['pair', 'b_id', 'b'],
      ['y', 'x_id', 'x']
    ]
  )
  const between = (from: string, to: string) => paths(table(db, from), table(db, to)).map(stops)
  assert.deepEqual(between('a', 'b'), ['b', 'pair b', 'hub b'])
  assert.deepEqual(between('a', 'y'), ['hub x y'])
  assert.deepEqual(between('a', 'alone'), [])
  assert.deepEqual(between('a', 'a'), [])
})

test('paths are connected, simple and end at the right table', () => {
  const node = fc.integer({ min: 0, max: 9 })
  fc.assert(
    fc.property(fc.array(fc.tuple(node, node), { maxLength: 40 }), node, node, (pairs, from, to) => {
      const db = database(
        Array.from({ length: 10 }, (_, i) => `t${i}`),
        pairs.map(([a, b], i) => [`t${a}`, `k${i}`, `t${b}`])
      )
      const start = table(db, `t${from}`)
      const end = table(db, `t${to}`)
      const found = paths(start, end)
      assert.ok(found.length <= 30)
      assert.equal(new Set(found.map(path => path.map(edge => edge.id).join())).size, found.length)
      for (const path of found) {
        const tables = [start, ...path.map(edge => edge.other)]
        assert.equal(new Set(tables).size, tables.length)
        assert.equal(tables.at(-1), end)
        for (const [i, edge] of path.entries()) assert.ok(tables[i]?.links.includes(edge))
      }
    })
  )
})

test('finds paths in 300 tables with hubs in under 100 ms', () => {
  const names = Array.from({ length: 300 }, (_, i) => `t${i}`)
  const links = names
    .slice(0, 299)
    .flatMap((name, i): Link[] => [0, 1, 2, i % 17, i % 41].map((to, k) => [name, `k${k}`, `t${to}`]))
  const db = database(names, links)
  const began = performance.now()
  assert.equal(paths(table(db, 't1'), table(db, 't2')).length, 30)
  assert.ok(paths(table(db, 't0'), table(db, 't1')).length > 1)
  assert.deepEqual(paths(table(db, 't0'), table(db, 't299')), [])
  assert.ok(performance.now() - began < 100)
})

test('searches labels before fields', () => {
  const db = database(['my_user', 'user_role', 'post', 'user', 'other'], [['post', 'user_id', 'user']])
  assert.deepEqual(labels(search(db.tables, ' User ')), ['user', 'user_role', 'my_user', 'post'])
  assert.deepEqual(search(db.tables, ''), db.tables)
})

test('writes SQL with every key pair and quoted names', () => {
  const db = database(['app.order', 'say "hi"'], [['app.order', 'x,y', 'say "hi"']])
  const order = table(db, 'app.order')
  assert.equal(previewSQL(order), 'SELECT *\nFROM "app"."order"\nLIMIT 100')
  assert.equal(
    joinSQL(order, order.links),
    `SELECT
  a."id" AS "app.order_id",
  a."title" AS "app.order_title",
  b."id" AS "say ""hi""_id",
  b."title" AS "say ""hi""_title"
FROM "app"."order" AS a
JOIN "say ""hi""" AS b ON a."x" = b."id" AND a."y" = b."title"
LIMIT 100`
  )
})
