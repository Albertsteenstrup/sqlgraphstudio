import { z } from 'zod'

z.config({ jitless: true })

export const TableId = z.string().brand('TableId')
export type TableId = z.infer<typeof TableId>

const Parameter = z.union([z.string(), z.number(), z.boolean(), z.null()])
export type Parameter = z.infer<typeof Parameter>

export const QueryInput = z.object({
  sql: z.string().trim().min(1, 'Enter a query.').max(64_000, 'Keep the query under 64,000 characters.'),
  params: z.array(Parameter).default([])
})

const Cell = z.object({ column: z.string(), value: z.string().nullable() })
const RowEdit = z.object({ key: z.array(Cell).min(1), set: z.array(Cell).min(1) })
export type RowEdit = z.infer<typeof RowEdit>

export const EditInput = z.object({
  table: z.object({ schema: z.string().nullable(), name: z.string() }),
  edits: z.array(RowEdit).min(1)
})
export type EditInput = z.infer<typeof EditInput>

export const DatabaseName = z.string()

export const PostgresInput = z.object({
  uri: z.string().trim().min(1, 'Enter a PostgreSQL connection URI.'),
  ca: z.string().nullable(),
  unverified: z.boolean()
})

const TableRef = z.union([z.string(), z.tuple([z.string(), z.string()])])
export type TableRef = z.infer<typeof TableRef>

export const ClusterSpec = z.array(
  z.object({
    label: z.string().trim().min(1, 'Give each cluster a name.'),
    tables: z.array(TableRef).min(1, 'Add a table to each cluster.')
  })
)
export type ClusterSpec = z.infer<typeof ClusterSpec>

export type CatalogField = {
  name: string
  type: string
  pk: boolean
  required: boolean
  filled: number | null
  editable: boolean
}

export type CatalogTable = {
  id: TableId
  schema: string | null
  name: string
  view: boolean
  fields: CatalogField[]
  rows: number | null
  bytes: number | null
}

type CatalogLink = {
  from: TableId
  to: TableId
  keys: string[]
  target: string[]
}

export type Catalog = {
  key: string
  name: string
  engine: 'PostgreSQL' | 'SQLite'
  sample: boolean
  clusters: ClusterSpec | null
  tables: CatalogTable[]
  links: CatalogLink[]
}

export type QueryResult = {
  columns: string[]
  rows: unknown[][]
  more: boolean
}

export type Session = { catalog: Catalog; token: string }

export type Failure = { error: string; code: 'expired' | 'certificate' | 'failed' }
