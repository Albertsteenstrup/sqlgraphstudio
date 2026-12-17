import { readFileSync } from 'node:fs'
import { constants, DatabaseSync } from 'node:sqlite'
import { gunzipSync } from 'node:zlib'
import { z } from 'zod'
import { ClusterSpec, type Catalog } from '../shared/schema.ts'
import { quote, tableId } from '../shared/text.ts'
import { bounded, fingerprint, result, SourceError, type Source } from './source.ts'

const Size = z.object({ name: z.string(), bytes: z.number() })
const Item = z.object({ name: z.string(), type: z.enum(['table', 'view']) })
const Column = z.object({ name: z.string(), type: z.string(), notnull: z.number(), pk: z.number() })
const Reference = z.object({
  id: z.number(),
  seq: z.number(),
  table: z.string(),
  from: z.string(),
  to: z.string().nullable()
})
const Counts = z.record(z.string(), z.number())
const Sample = z.object({ name: z.string(), clusters: ClusterSpec })

const storedSizes = `
  SELECT s.tbl_name AS name, SUM(d.pgsize) AS bytes FROM dbstat d JOIN sqlite_schema s ON s.name = d.name
  WHERE s.type IN ('table','index') GROUP BY s.tbl_name`
const allowed = [constants.SQLITE_SELECT, constants.SQLITE_READ, constants.SQLITE_FUNCTION, constants.SQLITE_RECURSIVE]

const sameName = (left: string, right: string) => left.toLowerCase() === right.toLowerCase()

function attempt<T>(get: () => T, fallback: T) {
  try {
    return get()
  } catch {
    return fallback
  }
}

function readSchema(db: DatabaseSync): Pick<Catalog, 'tables' | 'links'> {
  const read = <T>(row: z.ZodType<T>, sql: string, ...params: string[]) =>
    z.array(row).parse(db.prepare(sql).all(...params))
  const sizes = new Map(read(Size, storedSizes).map(({ name, bytes }) => [name, bytes]))
  const items = read(
    Item,
    "SELECT name, type FROM sqlite_schema WHERE type IN ('table','view') AND name NOT GLOB 'sqlite_*' ORDER BY name"
  ).map(({ name, type }) => {
    const view = type === 'view'
    const columns = attempt(
      () =>
        read(
          Column,
          'SELECT name, type, "notnull", pk FROM pragma_table_xinfo(?) WHERE hidden <> 1 ORDER BY cid',
          name
        ),
      []
    )
    const counts = ['*', ...columns.map(column => quote(column.name))].map(
      (column, index) => `COUNT(${column}) AS c${index}`
    )
    const [count = {}] = view ? [] : attempt(() => read(Counts, `SELECT ${counts.join()} FROM ${quote(name)}`), [])
    const rows = count.c0 ?? null
    const fields = columns.map((column, index) => ({
      name: column.name,
      type: column.type || 'any',
      pk: column.pk > 0,
      required: column.notnull > 0,
      filled: rows ? (count[`c${index + 1}`] ?? 0) / rows : null,
      editable: false
    }))
    const primary = columns.filter(column => column.pk).toSorted((left, right) => left.pk - right.pk)
    return {
      primary,
      table: { id: tableId(null, name), schema: null, name, view, fields, rows, bytes: sizes.get(name) ?? null }
    }
  })
  const links = items.flatMap(({ table }) => {
    const references = read(Reference, 'SELECT * FROM pragma_foreign_key_list(?) ORDER BY id, seq', table.name)
    return [...Map.groupBy(references, reference => reference.id).values()].flatMap(parts => {
      const other = items.find(item => parts.some(part => sameName(part.table, item.table.name)))
      const target = parts.flatMap(({ to, seq }) => {
        const column = to === null ? other?.primary[seq] : other?.table.fields.find(field => sameName(field.name, to))
        return column ? [column.name] : []
      })
      if (!other || target.length < parts.length) return []
      return [{ from: table.id, to: other.table.id, keys: parts.map(part => part.from), target }]
    })
  })
  return { tables: items.map(item => item.table), links }
}

function open(bytes: Buffer, about: Pick<Catalog, 'key' | 'name' | 'sample' | 'clusters'>): Source {
  if (bytes.length < 100 || bytes.toString('latin1', 0, 16) !== 'SQLite format 3\0')
    throw new SourceError('Choose a valid SQLite database file.')
  const db = new DatabaseSync(':memory:', { allowExtension: false, defensive: true })
  try {
    if (bytes[18] === 2 && bytes[19] === 2) bytes.fill(1, 18, 20)
    db.deserialize(bytes)
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON')
    const catalog: Catalog = { ...about, engine: 'SQLite', ...readSchema(db) }
    db.setAuthorizer((action, name) =>
      allowed.includes(action) || (action === constants.SQLITE_PRAGMA && name === 'data_version')
        ? constants.SQLITE_OK
        : constants.SQLITE_DENY
    )
    return {
      catalog: async () => catalog,
      async query(sql, params) {
        const text = bounded(sql)
        db.prepare(sql)
        const statement = db.prepare(text, { returnArrays: true, readBigInts: true })
        const rows = statement.all(...params.map(value => (typeof value === 'boolean' ? Number(value) : value)))
        return result(
          statement.columns().map(column => column.name),
          z.array(z.array(z.unknown())).parse(rows)
        )
      },
      close: () => db.close()
    }
  } catch (error) {
    db.close()
    throw error
  }
}

export const sqlite = (bytes: Buffer, name: string) =>
  open(bytes, { key: fingerprint(name), name, sample: false, clusters: null })

const file = (name: string) => readFileSync(new URL(name, import.meta.url))

export function sample() {
  const about = Sample.parse(JSON.parse(file('sample.json').toString()))
  return open(gunzipSync(file('sample.sqlite.gz')), { key: 'sample', sample: true, ...about })
}
