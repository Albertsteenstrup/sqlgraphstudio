import type { Catalog, CatalogField, CatalogTable, TableId } from '../shared/schema.ts'

export type Tone = 'plain' | 'teal' | 'blue' | 'grape' | 'amber' | 'rose' | 'cyan' | 'moss' | 'coral'

export type Field = CatalogField & { fk: boolean; ref: boolean }

export type Edge = {
  id: number
  other: Table
  keys: string[]
  target: string[]
  out: boolean
  filled: number | null
}

export type Group = { label: string; tables: Table[]; tone: Tone; named: boolean }

export type Table = Omit<CatalogTable, 'fields'> & {
  index: number
  label: string
  estimated: boolean
  fields: Field[]
  links: Edge[]
  group: Group | null
}

export type Neighbor = { table: Table; links: Edge[] }

export type MapLink = { from: number; to: number; count: number; strong: boolean }

export type SchemaSummary = { name: string; tables: number; shown: boolean }

export type Database = Pick<Catalog, 'name' | 'engine' | 'sample'> & {
  tables: Table[]
  byId: Map<TableId, Table>
  byLabel: Map<string, Table>
  groups: Group[]
  schemas: SchemaSummary[]
}

export type Match = { column: string; value: string }[]

export type Route =
  | { at: 'overview' }
  | { at: 'group'; group: Group }
  | { at: 'table'; table: Table }
  | { at: 'path'; table: Table; to: Table; choice: number }
  | { at: 'rows'; table: Table; match: Match; filter?: Match[number] | undefined }
  | { at: 'sql' }
