import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage } from 'node:http'
import { basename, extname, join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { build } from 'esbuild'
import { z } from 'zod'
import { DatabaseName, EditInput, PostgresInput, QueryInput, type Failure, type Session } from '../shared/schema.ts'
import { saveClusters, withClusters } from './clusters.ts'
import { postgres } from './postgres.ts'
import { SourceError, type Source } from './source.ts'
import { sqliteSource } from './sqlite-process.ts'

const port = Number(process.env.PORT || 4173)
const hosts = [`127.0.0.1:${port}`, `localhost:${port}`]
const root = join(import.meta.dirname, '..')
const idle = 8 * 60 * 60 * 1000
const contentTypes = new Map([
  ['.js', 'text/javascript'],
  ['.css', 'text/css'],
  ['.svg', 'image/svg+xml'],
  ['.woff2', 'font/woff2']
])
const security = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff'
}

const { outputFiles } = await build({
  absWorkingDir: root,
  entryPoints: ['web/app.tsx'],
  outdir: 'app',
  write: false,
  bundle: true,
  minify: true,
  legalComments: 'none',
  jsx: 'automatic',
  loader: { '.woff2': 'file' }
})
const assets = new Map(outputFiles.map(file => ['/' + basename(file.path), file.contents]))
assets.set('/', await readFile(join(root, 'web/index.html')))
assets.set('/logo.svg', await readFile(join(root, 'web/logo.svg')))

const sessions = new Map<string, { source: Source; timer: NodeJS.Timeout }>()

const failure = (error: unknown): Failure => {
  const message = error instanceof z.ZodError ? error.issues[0]?.message : error instanceof Error && error.message
  return {
    error: (message || 'The request failed.').slice(0, 300),
    code: error instanceof SourceError ? error.code : 'failed'
  }
}

const saved = new Map<string, string>()
for (const key of Object.keys(process.env).toSorted((a, b) => a.localeCompare(b))) {
  const uri = process.env[key]
  const [found, name = 'Default'] = /^DATABASE_URL(?:_(.+))?$/.exec(key) ?? []
  if (found && uri) saved.set(name.replaceAll('_', ' '), uri)
}
const names = saved.size ? [...saved.keys()] : ['Sample']
const opened = new Map<string, Source>()

function open(name: string) {
  const uri = saved.get(name)
  const source = opened.get(name) ?? (uri ? postgres({ uri, ca: null, unverified: false }, name) : sqliteSource(null))
  opened.set(name, source)
  return source
}

function current(token: string) {
  const session = sessions.get(token)
  if (session) {
    session.timer.refresh()
    return session.source
  }
  const name = names.find(each => !token || each === token)
  if (name) return open(name)
  throw new SourceError('The connection expired. Connect again.', 'expired')
}

async function drop(token: string) {
  const session = sessions.get(token)
  sessions.delete(token)
  clearTimeout(session?.timer)
  await session?.source.close()
}

async function connect(source: Source, previous: string): Promise<Session> {
  try {
    const catalog = await source.catalog()
    if (!catalog.tables.length) throw new SourceError('The database has no table or view that you can read.')
    const token = randomUUID()
    sessions.set(token, { source, timer: setTimeout(drop, idle, token).unref() })
    await drop(previous)
    return { catalog: await withClusters(catalog), token }
  } catch (error) {
    await source.close()
    throw error
  }
}

function body(request: IncomingMessage, limit: number, advice: string) {
  if (Number(request.headers['content-length'] ?? Infinity) > limit) throw new SourceError(advice)
  return buffer(request)
}

async function json<T>(request: IncomingMessage, schema: z.ZodType<T>) {
  const text = (await body(request, 256 * 1024, 'Keep the request under 256 KiB.')).toString()
  try {
    return schema.parse(JSON.parse(text))
  } catch (error) {
    throw error instanceof SyntaxError ? new SourceError('Send valid JSON.') : error
  }
}

async function act(request: IncomingMessage, token: string) {
  switch (request.url) {
    case '/api/catalog':
      return withClusters(await current(token).catalog())
    case '/api/query': {
      const { sql, params } = await json(request, QueryInput)
      return current(token).query(sql, params)
    }
    case '/api/edit': {
      const { edit } = current(token)
      if (!edit) throw new SourceError('This database cannot be edited here.')
      return edit(await json(request, EditInput))
    }
    case '/api/databases':
      return names
    case '/api/open': {
      const catalog = await current(await json(request, DatabaseName)).catalog()
      await drop(token)
      return withClusters(catalog)
    }
    case '/api/clusters':
      return saveClusters(await current(token).catalog(), await json(request, z.unknown()))
    case '/api/postgres':
      return connect(postgres(await json(request, PostgresInput)), token)
    case '/api/sqlite': {
      const name = decodeURIComponent(String(request.headers['x-name']))
      return connect(
        sqliteSource({ bytes: await body(request, 64 * 1024 * 1024, 'Choose a file under 64 MiB.'), name }),
        token
      )
    }
    default:
      throw new SourceError('Unknown action.')
  }
}

function encode(this: Record<string, unknown>, key: string, value: unknown) {
  if (this[key] instanceof Uint8Array) return '[binary]'
  return typeof value === 'bigint' || (typeof value === 'number' && !Number.isFinite(value)) ? String(value) : value
}

const server = createServer(async (request, response) => {
  for (const [name, value] of Object.entries(security)) response.setHeader(name, value)
  const { host = '', origin, 'x-studio': token } = request.headers
  const url = request.url ?? '/'
  if (!hosts.includes(host)) return response.writeHead(403).end()
  if (request.method === 'GET') {
    const content = assets.get(url)
    if (!content) return response.writeHead(404).end()
    return response.setHeader('Content-Type', contentTypes.get(extname(url)) ?? 'text/html; charset=utf-8').end(content)
  }
  if (request.method !== 'POST' || origin !== 'http://' + host || typeof token !== 'string')
    return response.writeHead(403).end()
  response.setHeader('Content-Type', 'application/json')
  try {
    return response.end(JSON.stringify(await act(request, decodeURIComponent(token)), encode))
  } catch (error) {
    return response.writeHead(400).end(JSON.stringify(failure(error)))
  }
})
server.listen(port, '127.0.0.1', () => console.log('SQL Graph Studio  http://' + hosts[0]))
process.on('exit', () => {
  for (const source of [...opened.values(), ...[...sessions.values()].map(session => session.source)])
    void source.close()
})
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit())
