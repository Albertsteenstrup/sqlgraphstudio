import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { sqliteSource } from './sqlite-process.ts'

test('an endless query stops, and the next query still answers', async t => {
  const source = sqliteSource(null)
  t.after(source.close)
  const endless = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT COUNT(*) FROM n'
  const [stopped, next] = await Promise.allSettled([source.query(endless, []), source.query('SELECT 1 AS one', [])])
  assert.match(String(stopped.status === 'rejected' && stopped.reason), /more than 12 seconds/)
  assert.deepEqual(next.status === 'fulfilled' && next.value.rows, [[1n]])
})

test('a file that is no database gives its reason', async t => {
  const bytes = await readFile(new URL('../package.json', import.meta.url))
  const source = sqliteSource({ bytes, name: 'package' })
  t.after(source.close)
  await assert.rejects(source.catalog(), /valid SQLite database/)
})
