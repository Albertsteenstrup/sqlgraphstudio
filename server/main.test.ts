import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { request, type OutgoingHttpHeaders } from 'node:http'
import { createServer } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { text } from 'node:stream/consumers'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'

async function freePort() {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  probe.close()
  return typeof address === 'object' && address ? address.port : 0
}

const start = (env: NodeJS.ProcessEnv) =>
  spawn(process.execPath, [fileURLToPath(new URL('main.ts', import.meta.url))], {
    cwd: '/',
    env: { PATH: process.env.PATH, ...env }
  })

async function serve(env: NodeJS.ProcessEnv) {
  const port = await freePort()
  const child = start({ PORT: String(port), ...env })
  after(() => child.kill())
  await once(child.stdout, 'data')
  return port
}

const port = await serve({})

async function send(method: string, path: string, headers: OutgoingHttpHeaders, body: string | Uint8Array = '') {
  const outgoing = request({ host: '127.0.0.1', port, method, path, headers })
  outgoing.end(body)
  const [response] = await once(outgoing, 'response')
  return { status: response.statusCode, type: response.headers['content-type'], body: await text(response) }
}

const local = `127.0.0.1:${port}`

async function act(action: string, input: unknown, token = '', headers: OutgoingHttpHeaders = {}) {
  const body = input instanceof Uint8Array ? input : JSON.stringify(input)
  const page = { Host: local, Origin: 'http://' + local, 'X-Studio': token, ...headers }
  const response = await send('POST', '/api/' + action, page, body)
  return { status: response.status, data: response.body && JSON.parse(response.body) }
}

test('the page loads from both local names only', async () => {
  for (const host of [local, `localhost:${port}`]) assert.equal((await send('GET', '/', { Host: host })).status, 200)
  assert.equal((await send('GET', '/app.js', { Host: local })).type, 'text/javascript')
  assert.equal((await send('GET', '/app.css', { Host: local })).type, 'text/css')
  assert.equal((await send('GET', '/logo.svg', { Host: local })).type, 'image/svg+xml')
  assert.equal((await send('GET', '/', { Host: `example.org:${port}` })).status, 403)
  assert.equal((await send('GET', '/package.json', { Host: local })).status, 404)
})

test('an action needs the origin of the page and its header', async () => {
  assert.equal(
    (await act('catalog', null, '', { Host: `localhost:${port}`, Origin: `http://localhost:${port}` })).status,
    200
  )
  assert.equal((await act('catalog', null, '', { Origin: 'http://example.org' })).status, 403)
  assert.equal((await send('POST', '/api/catalog', { Host: local, Origin: 'http://' + local }, 'null')).status, 403)
})

test('the sample answers the catalog and a query', async () => {
  const { data } = await act('catalog', null)
  assert.deepEqual([data.key, data.tables.length], ['sample', 35])
  const { data: page } = await act('query', { sql: "SELECT 9007199254740993 AS n, x'00' AS b, 1e999 AS f" })
  assert.deepEqual(page, {
    columns: ['n', 'b', 'f'],
    rows: [['9007199254740993', '[binary]', 'Infinity']],
    more: false
  })
})

test('a failure gives a message and a code', async () => {
  const expired = { error: 'The connection expired. Connect again.', code: 'expired' }
  assert.deepEqual(await act('catalog', null, 'gone'), { status: 400, data: expired })
  assert.deepEqual((await act('query', { sql: ' ' })).data, { error: 'Enter a query.', code: 'failed' })
  assert.match((await act('query', { sql: 'SELECT missing' })).data.error, /no such column: missing/)
  assert.equal((await act('query', 'x'.repeat(300_000))).data.error, 'Keep the request under 256 KiB.')
})

test('an upload opens, answers and closes', async () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE pets (name text); INSERT INTO pets VALUES (NULL)')
  const { data } = await act('sqlite', db.serialize(), '', { 'X-Name': encodeURIComponent('Dýr.sqlite') })
  db.close()
  assert.deepEqual([data.catalog.name, data.catalog.tables[0].name], ['Dýr.sqlite', 'pets'])
  assert.deepEqual((await act('query', { sql: 'SELECT * FROM pets' }, data.token)).data.rows, [[null]])
  assert.equal((await act('open', 'Sample', data.token)).data.key, 'sample')
  assert.equal((await act('catalog', null, data.token)).data.code, 'expired')
})

test('clusters stay with a database that changes', async () => {
  async function upload(sql: string) {
    const db = new DatabaseSync(':memory:')
    db.exec(sql)
    const { data } = await act('sqlite', db.serialize(), '', { 'X-Name': 'clusters-test.sqlite' })
    db.close()
    return data
  }
  const spec = [{ label: 'Animals', tables: ['pets'] }]
  const first = await upload('CREATE TABLE pets (name text)')
  assert.equal(first.catalog.clusters, null)
  assert.deepEqual((await act('clusters', spec, first.token)).data.clusters, spec)
  const { token, catalog } = await upload('CREATE TABLE pets (name text); CREATE TABLE owners (name text)')
  assert.deepEqual([catalog.clusters, catalog.tables.length], [spec, 2])
  const wrong = [{ label: 'Animals', tables: ['gone'] }]
  assert.equal((await act('clusters', wrong, token)).data.error, 'There is no table "gone".')
  assert.equal((await act('clusters', null, token)).data.clusters, null)
})

test('each DATABASE_URL is a saved database, and one that fails keeps its URI secret', async () => {
  const uri = `postgres://me:s3cret@localhost:${await freePort()}/app`
  const saved = await serve({
    DATABASE_URL_Webshop_EU: uri,
    DATABASE_URL_HR: uri,
    DATABASE_URL_Zürich: uri,
    DATABASE_URLS: uri
  })
  const host = `127.0.0.1:${saved}`
  const ask = (action: string, input: unknown, token = '') =>
    fetch(`http://${host}/api/${action}`, {
      method: 'POST',
      headers: { Origin: 'http://' + host, 'X-Studio': token },
      body: JSON.stringify(input)
    }).then(response => response.json())
  assert.deepEqual(await ask('databases', null), ['HR', 'Webshop EU', 'Zürich'])
  const refused = { error: 'The server refused the connection. Check the host and the port.', code: 'failed' }
  assert.deepEqual(await ask('catalog', null), refused)
  assert.deepEqual(await ask('open', 'Webshop EU'), refused)
  assert.deepEqual(await ask('catalog', null, encodeURIComponent('Zürich')), refused)
  assert.equal((await ask('catalog', null, 'Other')).code, 'expired')
})
