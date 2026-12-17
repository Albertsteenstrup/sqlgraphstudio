import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { tableId } from '../shared/text.ts'
import { sample, sqlite } from './sqlite.ts'

const bytesOf = (sql: string) => {
  const db = new DatabaseSync(':memory:')
  db.exec(sql)
  const bytes = Buffer.from(db.serialize())
  db.close()
  return bytes
}

const example = bytesOf(`
  CREATE TABLE "my table" (b integer, a text, note text, PRIMARY KEY (a, b));
  CREATE TABLE "other""data" (x text, y integer, FOREIGN KEY (x, y) REFERENCES "My Table");
  CREATE TABLE named (c text REFERENCES "other""data" (X));
  CREATE TABLE empty (id integer);
  CREATE VIEW projection AS SELECT * FROM "my table";
  INSERT INTO "my table" VALUES (5, 'a', NULL), (6, 'a', 'kept');
  INSERT INTO "other""data" VALUES ('a', 5)`)

test('the sample holds the full schema and its rows', async t => {
  const source = sample()
  t.after(source.close)
  const { key, sample: isSample, tables, links } = await source.catalog()
  assert.deepEqual([key, isSample, tables.length, links.length], ['sample', true, 35, 29])
  assert.equal(
    tables.reduce((sum, table) => sum + (table.rows ?? 0), 0),
    4400
  )
  assert.ok(tables.every(table => table.fields.length && table.bytes !== null))
  const page = await source.query('SELECT id FROM order_lines ORDER BY id;', [])
  assert.deepEqual([page.rows.length, page.more], [200, true])
})

test('an upload keeps composite keys, quoted names, views and fill rates', async t => {
  const source = sqlite(example, 'Example')
  t.after(source.close)
  const { tables, links } = await source.catalog()
  const other = tableId(null, 'other"data')
  assert.deepEqual(links, [
    { from: tableId(null, 'named'), to: other, keys: ['c'], target: ['x'] },
    { from: other, to: tableId(null, 'my table'), keys: ['x', 'y'], target: ['a', 'b'] }
  ])
  const shape = (name: string) => {
    const table = tables.find(entry => entry.name === name)
    return [table?.view, table?.rows, table?.fields.map(field => field.filled)]
  }
  assert.deepEqual(shape('my table'), [false, 2, [1, 1, 0.5]])
  assert.deepEqual(shape('empty'), [false, 0, [null]])
  assert.deepEqual(shape('projection'), [true, null, [null, null, null]])
  const found = await source.query('SELECT b FROM projection WHERE a = ? AND b < ?', ['a', 6])
  assert.deepEqual(found, { columns: ['b'], rows: [[5n]], more: false })
})

test('a file opens with a broken view, a broken index and a full text table', async t => {
  const source = sqlite(
    bytesOf(`
      CREATE TABLE gone (id integer);
      CREATE VIEW broken AS SELECT * FROM gone;
      CREATE VIRTUAL TABLE lost USING fts5(id, content='gone');
      DROP TABLE gone;
      CREATE VIRTUAL TABLE notes USING fts5(body);
      INSERT INTO notes VALUES ('hello world')`),
    'Example'
  )
  t.after(source.close)
  const { tables } = await source.catalog()
  assert.deepEqual(tables.find(table => table.name === 'broken')?.fields, [])
  assert.equal(tables.find(table => table.name === 'lost')?.rows, null)
  await assert.rejects(source.query('SELECT * FROM broken', []), /no such table/)
  const found = await source.query("/* a */ /* b **/ -- c\nSELECT body FROM notes WHERE notes MATCH 'hello'", [])
  assert.deepEqual(found.rows, [['hello world']])
})

test('writes and second statements are refused', async t => {
  const source = sqlite(example, 'Example')
  t.after(source.close)
  for (const sql of [
    'DELETE FROM "my table"',
    'WITH x AS (SELECT 1) DELETE FROM "my table"',
    '/* a */ DELETE FROM "my table" /* */ SELECT 1',
    'SELECT 1; DELETE FROM "my table"',
    'SELECT 1); DELETE FROM "my table"; SELECT * FROM (SELECT 1',
    'PRAGMA query_only = OFF',
    '-- note\nDELETE FROM "my table"',
    "ATTACH 'other.sqlite' AS other"
  ])
    await assert.rejects(source.query(sql, []), sql)
  assert.deepEqual((await source.query('SELECT COUNT(*) FROM "my table"', [])).rows, [[2n]])
})

test('a file that is not SQLite is refused', () => {
  const message = 'Choose a valid SQLite database file.'
  assert.throws(() => sqlite(Buffer.alloc(1024), 'x'), { message })
  assert.throws(() => sqlite(Buffer.from('SQLite format 3\0'), 'x'), { message })
})
