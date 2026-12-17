import assert from 'node:assert/strict'
import { userInfo } from 'node:os'
import test from 'node:test'
import * as fc from 'fast-check'
import { parseConnection } from './uri.ts'

test('a raw password may hold every URI delimiter', () => {
  const password = 'p@ss/w:rd?#1[x]%zz@'
  assert.deepEqual(parseConnection(`postgresql://postgres.ref:${password}@db.example.org:6543/my%20db?a=b`), {
    host: 'db.example.org',
    port: 6543,
    user: 'postgres.ref',
    password,
    database: 'my db',
    tls: 'verify',
    root: null
  })
})

test('a local host needs no user, password or port', () => {
  const local = { port: 5432, user: userInfo().username, password: '', database: 'app', tls: 'off', root: null }
  assert.deepEqual(parseConnection('postgres://localhost/app'), { host: 'localhost', ...local })
  assert.deepEqual(parseConnection('postgres://[::1]/app'), { host: '::1', ...local })
})

const tls = (mode: string) => parseConnection(`postgres://u:p@db.example.org/app?sslmode=${mode}`).tls

test('sslmode sets the TLS mode', () => {
  assert.equal(tls('disable'), 'off')
  assert.equal(tls('no-verify'), 'encrypt')
  for (const mode of ['allow', 'prefer', 'require', 'verify-ca', 'verify-full']) assert.equal(tls(mode), 'verify')
  assert.equal(parseConnection('postgres://u@localhost/app?sslmode=verify-full').tls, 'verify')
})

test('sslrootcert names the root certificate file', () => {
  const { root, tls: mode } = parseConnection('postgres://u:p@db.example.org/app?sslrootcert=certs/root%201.crt')
  assert.deepEqual([root, mode], ['certs/root 1.crt', 'verify'])
})

test('each error says what to do and holds no secret', () => {
  const errors: [string, string][] = [
    [
      'postgresql://postgres:[YOUR-PASSWORD]@db.example.org/app',
      'Replace [YOUR-PASSWORD] with your database password.'
    ],
    ['https://u:s3cret@db.example.org/app', 'Write the URI as postgresql://user:password@host:5432/database.'],
    ['postgres://u:s3cret@db.example.org', 'Write the URI as postgresql://user:password@host:5432/database.'],
    ['postgres://u:s3cret@db.example.org:70000/app', 'Use a port from 1 to 65535.'],
    ['postgres://u:s3cret@db.example.org/app?sslmode=maybe', 'Set sslmode to disable, no-verify or verify-full.'],
    ['postgres://u@db.example.org/app', 'Add the database password to the URI.'],
    ['postgres://db.example.org/app', 'Add the database user to the URI.']
  ]
  for (const [uri, message] of errors) assert.throws(() => parseConnection(uri), { message })
})

test('every user and password survives the URI', () => {
  const text = fc.string({ minLength: 1, unit: 'binary' })
  fc.assert(
    fc.property(text, text, (user, password) => {
      const uri = `postgres://${encodeURIComponent(user)}:${encodeURIComponent(password)}@db.example.org/app`
      const parsed = parseConnection(uri)
      assert.deepEqual([parsed.user, parsed.password], [user, password])
    })
  )
  const delimiters = fc.string({ minLength: 1, unit: fc.constantFrom(...'@:/?#[]ab1. ') })
  const raw = fc.oneof(text, delimiters).filter(password => !password.includes('%'))
  fc.assert(
    fc.property(raw, password => {
      assert.equal(parseConnection(`postgres://me:${password}@db.example.org:5432/app`).password, password)
    })
  )
})
