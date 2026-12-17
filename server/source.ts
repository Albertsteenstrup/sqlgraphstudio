import { createHash } from 'node:crypto'
import type { Catalog, EditInput, Failure, Parameter, QueryResult } from '../shared/schema.ts'

export type Source = {
  catalog: () => Promise<Catalog>
  query: (sql: string, params: Parameter[]) => Promise<QueryResult>
  edit?: (input: EditInput) => Promise<unknown[][]>
  close: () => Promise<void> | void
}

export class SourceError extends Error {
  code: Failure['code']
  constructor(message: string, code: Failure['code'] = 'failed') {
    super(message)
    this.code = code
  }
}

const limit = 200

export const fingerprint = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex').slice(0, 24)

export function bounded(sql: string) {
  const text = sql.trim().replace(/;\s*$/, '')
  if (!/^(--.*\n\s*|\/\*([^*]|\*(?!\/))*\*\/\s*)*(select|with)\b/i.test(text))
    throw new SourceError('Enter one SELECT or WITH query.')
  return `SELECT * FROM (\n${text}\n) AS studio_result LIMIT ${limit + 1}`
}

export const result = (columns: string[], rows: unknown[][]): QueryResult => ({
  columns,
  rows: rows.slice(0, limit),
  more: rows.length > limit
})
