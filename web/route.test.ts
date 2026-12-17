import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as fc from 'fast-check'
import { tableId } from '../shared/text.ts'
import { indexCatalog } from './model.ts'
import { conditions } from './filters.ts'
import { formatRoute, parseRoute } from './route.ts'
import type { Route, Rule } from './types.ts'

const text = (minLength: number) =>
  fc.oneof(
    fc.string({ minLength, unit: 'grapheme' }),
    fc.string({ minLength, unit: fc.constantFrom('/', '.', '%', '?', '#', '&', '=', '+', ' ', '"', '\n', '2', 'é') })
  )

const database = (names: string[]) =>
  indexCatalog(
    {
      key: 'test',
      name: 'Test',
      engine: 'SQLite',
      sample: false,
      clusters: names.slice(0, 1).map(name => ({ label: name, tables: [name] })),
      tables: names.map(name => ({
        id: tableId(null, name),
        schema: null,
        name,
        view: false,
        fields: [{ name, type: 'text', pk: false, required: false, filled: null, editable: false }],
        rows: null,
        bytes: null
      })),
      links: []
    },
    null
  )

const rules = [...Object.keys(conditions), 'only', 'except'] as Rule[]

test('every route survives its address', () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(text(1), { minLength: 2, maxLength: 2 }),
      fc.uniqueArray(fc.tuple(fc.constantFrom(...rules), fc.array(text(0), { minLength: 1, maxLength: 3 })), {
        maxLength: 3,
        selector: ([rule]) => rule
      }),
      fc.nat({ max: 29 }),
      (names, chosen, choice) => {
        const db = database(names)
        const [table, to] = db.tables
        const [group] = db.groups
        assert.ok(table && to && group)
        const filters = chosen.map(([rule, values]) => ({ column: table.name, rule, values }))
        const routes: Route[] = [
          { at: 'overview' },
          { at: 'sql' },
          { at: 'group', group },
          { at: 'table', table },
          { at: 'path', table, to, choice },
          { at: 'rows', table, filters },
          { at: 'rows', table, filters, sort: { column: table.name, desc: choice > 9 } }
        ]
        for (const route of routes) {
          const address = new URL(formatRoute(route), 'http://localhost').hash
          const back = parseRoute(address, db)
          assert.equal(formatRoute(back), formatRoute(route))
          assert.equal(back.at, route.at)
          if (back.at === 'rows' && route.at === 'rows')
            assert.deepEqual([back.filters, back.sort], [filters, route.sort])
          if ('table' in back) assert.equal(back.table, table)
          if (back.at === 'path') assert.deepEqual([back.to, back.choice], [to, choice])
        }
      }
    ),
    { numRuns: 1000 }
  )
})

test('a broken or unknown address opens the overview', () => {
  const db = database(['a', 'b'])
  for (const hash of ['', '#', '#/table/gone', '#/group/b', '#/rows/%E0%A4%A', '#/nothing'])
    assert.deepEqual(parseRoute(hash, db), { at: 'overview' })
})
