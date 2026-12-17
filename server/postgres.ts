import { readFileSync } from 'node:fs'
import { Pool, types, type PoolClient } from 'pg'
import type { z } from 'zod'
import type { CatalogTable, PostgresInput, RowEdit, TableId } from '../shared/schema.ts'
import { quote, tableId } from '../shared/text.ts'
import { bounded, fingerprint, result, SourceError, type Source } from './source.ts'
import { parseConnection } from './uri.ts'

const tablesSQL = `
  WITH stats AS (
    SELECT DISTINCT ON (schemaname, tablename, attname) schemaname, tablename, attname, null_frac
    FROM pg_catalog.pg_stats ORDER BY schemaname, tablename, attname, inherited DESC
  )
  SELECT c.oid, n.nspname AS schema, c.relname AS name, c.relkind IN ('v','m') AS view,
    CASE WHEN c.relkind <> 'v' AND c.reltuples >= 0 THEN c.reltuples::float8 END AS rows,
    CASE WHEN c.relkind IN ('r','m') THEN pg_total_relation_size(c.oid)::float8 END AS bytes,
    json_agg(json_build_object(
      'name', a.attname, 'type', format_type(a.atttypid, a.atttypmod),
      'pk', COALESCE(a.attnum = ANY(pk.conkey), false), 'required', a.attnotnull,
      'filled', CASE WHEN a.attnotnull THEN 1 ELSE 1 - s.null_frac END,
      'editable', c.relkind IN ('r','p') AND pk.conkey IS NOT NULL AND a.attgenerated = '' AND a.attidentity <> 'a'
        AND a.atttypid <> 'bytea'::regtype AND has_column_privilege(c.oid, a.attnum, 'UPDATE')
        AND current_setting('default_transaction_read_only') = 'off' AND NOT pg_is_in_recovery()
    ) ORDER BY a.attnum) AS fields
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  LEFT JOIN pg_catalog.pg_constraint pk ON pk.conrelid = c.oid AND pk.contype = 'p'
  LEFT JOIN stats s ON s.schemaname = n.nspname AND s.tablename = c.relname AND s.attname = a.attname
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND c.relkind IN ('r','p','m','v','f') AND NOT c.relispartition
    AND has_schema_privilege(n.oid, 'USAGE') AND has_table_privilege(c.oid, 'SELECT')
  GROUP BY c.oid, n.nspname, c.relname, c.relkind, c.reltuples
  ORDER BY (n.nspname = 'public') DESC, n.nspname, c.relname`

const linksSQL = `
  SELECT c.conrelid AS source, c.confrelid AS destination,
    array_agg(a.attname::text ORDER BY k.ord) AS keys,
    array_agg(b.attname::text ORDER BY k.ord) AS target
  FROM pg_catalog.pg_constraint c
  CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(src, dst, ord)
  JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.src
  JOIN pg_catalog.pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = k.dst
  WHERE c.contype = 'f' AND c.conparentid = 0
  GROUP BY c.oid, c.conrelid, c.confrelid ORDER BY c.conrelid, c.conname, c.oid`

type TableRow = Omit<CatalogTable, 'id'> & { oid: number }
type LinkRow = { source: number; destination: number; keys: string[]; target: string[] }

const { BOOL, BYTEA } = types.builtins
const asWritten = {
  getTypeParser: (type: number) => (type === BOOL || type === BYTEA ? types.getTypeParser(type) : String)
}

function update(table: string, { key, set }: RowEdit) {
  const pairs = [...set, ...key].map(({ column }, i) => `${quote(column)} = $${i + 1}`)
  const [values, match] = [pairs.slice(0, set.length).join(', '), pairs.slice(set.length).join(' AND ')]
  return `UPDATE ${table} SET ${values} WHERE ${match} RETURNING *`
}

function connectionError(error: Error & { code?: string }, database: string) {
  const { code = '', message } = error
  if (code === '28P01') return new SourceError('The server refused the user or the password. Check both.')
  if (code === '3D000') return new SourceError(`The server has no database "${database}". Check its name.`)
  if (message.includes('client password')) return new SourceError('Add the database password to the URI.')
  if (message.includes('does not support SSL'))
    return new SourceError('The server has no TLS. Add sslmode=disable to the URI to connect without encryption.')
  if (/CERT|UNABLE_TO|CRL|INVALID_CA|HOSTNAME_MISMATCH/.test(code))
    return new SourceError(
      'The server certificate could not be verified. Add its root certificate, for example as sslrootcert in the URI.',
      'certificate'
    )
  if (/ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/.test(code))
    return new SourceError(
      'The host could not be reached. Check its name. On Supabase, use the session pooler URI when your network has no IPv6.'
    )
  if (code === 'ECONNREFUSED') return new SourceError('The server refused the connection. Check the host and the port.')
  if (code === 'ETIMEDOUT' || message.includes('timeout'))
    return new SourceError('The server did not answer. Check the host and the port.')
  return new SourceError('The connection failed: ' + message)
}

function readRoot(path: string) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    throw new SourceError('The file in sslrootcert could not be read. Check its path.')
  }
}

export function postgres({ uri, ca, unverified }: z.infer<typeof PostgresInput>, name?: string): Source {
  const { tls, root, ...address } = parseConnection(uri)
  const { host, port, user, database } = address
  const trusted = ca ?? (root && readRoot(root))
  const key = fingerprint(JSON.stringify([host, port, user, database]))
  const pool = new Pool({
    ...address,
    ssl: tls !== 'off' && {
      rejectUnauthorized: !unverified && (tls === 'verify' || ca !== null),
      ...(trusted && { ca: trusted })
    },
    connectionTimeoutMillis: 15_000,
    query_timeout: 15_000,
    idleTimeoutMillis: 30_000,
    max: 2,
    application_name: 'SQL Graph Studio'
  })
  pool.on('error', () => {})
  pool.on('connect', client => client.on('error', () => {}))

  async function transact<T>(begin: string, end: string, work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect().catch(error => {
      throw connectionError(error, database)
    })
    try {
      await client.query(begin)
      await client.query("SET LOCAL statement_timeout = '12s'")
      const output = await work(client)
      await client.query(end)
      client.release()
      return output
    } catch (error) {
      client.release(true)
      throw error
    }
  }
  const read = <T>(work: (client: PoolClient) => Promise<T>) => transact('BEGIN READ ONLY', 'ROLLBACK', work)

  return {
    catalog: () =>
      read(async client => {
        const ids = new Map<number, TableId>()
        const tables = (await client.query<TableRow>(tablesSQL)).rows.map(({ oid, ...table }) => {
          const id = tableId(table.schema, table.name)
          ids.set(oid, id)
          return { id, ...table }
        })
        const links = (await client.query<LinkRow>(linksSQL)).rows.flatMap(({ source, destination, keys, target }) => {
          const from = ids.get(source)
          const to = ids.get(destination)
          return from && to ? [{ from, to, keys, target }] : []
        })
        return { key, name: name ?? database, engine: 'PostgreSQL', sample: false, clusters: null, tables, links }
      }),
    query: (sql, params) =>
      read(async client => {
        const statement = {
          text: bounded(sql),
          values: params,
          rowMode: 'array' as const,
          queryMode: 'extended',
          types: asWritten
        }
        const { fields, rows } = await client.query<unknown[]>(statement)
        return result(
          fields.map(field => field.name),
          rows
        )
      }),
    edit: ({ table: { schema, name: label }, edits }) =>
      transact('BEGIN', 'COMMIT', async client => {
        const rows: unknown[][] = []
        for (const edit of edits) {
          const found = await client.query<unknown[]>({
            text: update(tableId(schema, label), edit),
            values: [...edit.set, ...edit.key].map(({ value }) => value),
            rowMode: 'array',
            types: asWritten
          })
          if (found.rows.length !== 1)
            throw new SourceError('A row is gone, or you may not change it. Nothing was saved.')
          rows.push(...found.rows)
        }
        return rows
      }),
    close: () => pool.end()
  }
}
