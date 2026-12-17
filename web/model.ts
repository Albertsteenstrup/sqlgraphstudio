import type { Catalog, CatalogTable, ClusterSpec, TableId } from '../shared/schema.ts'
import { groupTables } from './clusters.ts'
import type { Database, Edge, MapLink, Neighbor, Table } from './types.ts'

const maxPaths = 30

const labelOf = ({ schema, name }: CatalogTable) =>
  schema === null || schema === 'public' ? name : `${schema}.${name}`

function shownSchemas(tables: readonly CatalogTable[], chosen: string[] | null) {
  const all = new Set(tables.map(t => t.schema))
  const known = chosen?.filter(name => all.has(name)) ?? []
  if (known.length) return new Set<string | null>(known)
  return tables.some(t => t.schema === 'public' && !t.view) ? new Set<string | null>(['public']) : all
}

function connect(catalog: Catalog, byId: Map<TableId, Table>) {
  for (const [id, { from, to, keys, target }] of catalog.links.entries()) {
    const holder = byId.get(from)
    const other = byId.get(to)
    if (!holder || !other) continue
    const held = holder.fields.filter(f => keys.includes(f.name))
    for (const field of held) field.fk = true
    for (const field of other.fields) if (target.includes(field.name)) field.ref = true
    const filled = held.reduce<number | null>(
      (low, f) => (low === null || f.filled === null ? null : Math.min(low, f.filled)),
      1
    )
    holder.links.push({ id, other, keys, target, out: true, filled })
    if (holder !== other) other.links.push({ id, other: holder, keys: target, target: keys, out: false, filled })
  }
}

export function indexCatalog(
  catalog: Catalog,
  choices: { clusters: ClusterSpec | null; schemas: string[] | null }
): Database {
  const all = catalog.tables.map((table, index): Table => ({
    ...table,
    index,
    label: labelOf(table),
    estimated: catalog.engine === 'PostgreSQL',
    fields: table.fields.map(f => ({ ...f, fk: false, ref: false })),
    links: [],
    group: null
  }))
  const byId = new Map(all.map(t => [t.id, t]))
  connect(catalog, byId)
  const shown = shownSchemas(catalog.tables, choices.schemas)
  const tables = all.filter(t => shown.has(t.schema))
  const groups = groupTables(
    tables.filter(t => !t.view),
    choices.clusters ?? catalog.clusters
  )
  for (const group of groups) for (const table of group.tables) table.group = group
  const schemas = [...Map.groupBy(all, t => t.schema)].map(([name, members]) => ({
    name: name ?? '',
    tables: members.length,
    shown: shown.has(name)
  }))
  return {
    name: catalog.name,
    engine: catalog.engine,
    sample: catalog.sample,
    tables,
    byId,
    byLabel: new Map(all.map(t => [t.label, t])),
    groups,
    schemas: schemas.length > 1 ? schemas : []
  }
}

const reach = (table: Table) => new Set(table.links.map(l => l.other).filter(other => other !== table)).size

export function neighbors(table: Table): { out: Neighbor[]; in: Neighbor[] } {
  const near = (other: Table) => Number(table.group !== null && other.group === table.group)
  const side = (out: boolean) =>
    [
      ...Map.groupBy(
        table.links.filter(l => l.out === out && l.other !== table),
        l => l.other
      )
    ]
      .map(([other, links]) => ({ table: other, links, reach: reach(other) }))
      .toSorted(
        (a, b) => b.reach - a.reach || near(b.table) - near(a.table) || a.table.label.localeCompare(b.table.label)
      )
  return { out: side(true), in: side(false) }
}

export function mapLinks(units: readonly (readonly Table[])[]): MapLink[] {
  const unitOf = new Map(units.flatMap((tables, unit) => tables.map(t => [t, unit] as const)))
  const links = units.flatMap((tables, from) => {
    const targets = tables
      .flatMap(t => t.links.filter(l => l.out).map(l => unitOf.get(l.other)))
      .filter(to => to !== undefined)
      .filter(to => to !== from)
    return [...Map.groupBy(targets, to => to)].map(([to, hits]) => ({ from, to, count: hits.length }))
  })
  const partners = units.map(() => new Map<number, number>())
  for (const { from, to, count } of links) {
    partners[from]?.set(to, (partners[from].get(to) ?? 0) + count)
    partners[to]?.set(from, (partners[to].get(from) ?? 0) + count)
  }
  const totals = partners.map(counts => counts.values().reduce((sum, count) => sum + count, 0))
  const strongest = partners.map((counts, unit) => {
    const strength = ([other, count]: [number, number]) => count / Math.sqrt((totals[unit] ?? 1) * (totals[other] ?? 1))
    const ranked = [...counts].toSorted((a, b) => strength(b) - strength(a) || a[0] - b[0])
    return new Set(ranked.slice(0, 2).map(([other]) => other))
  })
  return links.map(link => ({
    ...link,
    strong: Boolean(strongest[link.from]?.has(link.to) || strongest[link.to]?.has(link.from))
  }))
}

function distancesTo(end: Table) {
  const distances = new Map([[end, 0]])
  for (const [table, distance] of distances)
    for (const { other } of table.links) if (!distances.has(other)) distances.set(other, distance + 1)
  return distances
}

type Walk = { edges: Edge[]; weight: number; label: string }

export function paths(start: Table, end: Table): Edge[][] {
  const distances = distancesTo(end)
  const shortest = distances.get(start)
  if (!shortest) return []
  const known = new Map<Table, Walk[]>([[end, [{ edges: [], weight: 0, label: '' }]]])
  const walksFrom = (table: Table, steps: number): Walk[] => {
    const walks = table.links
      .filter(({ other }) => other !== start && distances.get(other) === steps - 1)
      .flatMap(edge => {
        const { other } = edge
        const rest = known.get(other) ?? walksFrom(other, steps - 1)
        const weight = other === end ? 0 : other.links.length
        return rest.map(walk => ({
          edges: [edge, ...walk.edges],
          weight: weight + walk.weight,
          label: other.label + '\0' + walk.label
        }))
      })
      .toSorted((a, b) => a.weight - b.weight || (a.label < b.label ? -1 : Number(a.label > b.label)))
      .slice(0, maxPaths)
    if (table !== start) known.set(table, walks)
    return walks
  }
  const walks = walksFrom(start, shortest)
  if (shortest === 1) walks.push(...walksFrom(start, 2))
  return walks.slice(0, maxPaths).map(walk => walk.edges)
}

export function search(tables: readonly Table[], term: string): Table[] {
  const wanted = term.trim().toLowerCase()
  if (!wanted) return [...tables]
  const rank = (table: Table): number => {
    const label = table.label.toLowerCase()
    if (label === wanted) return 0
    if (label.startsWith(wanted)) return 1
    if (label.includes(wanted)) return 2
    return table.fields.some(f => f.name.toLowerCase().includes(wanted)) ? 3 : 4
  }
  const ranks = Map.groupBy(tables, rank)
  return [0, 1, 2, 3].flatMap(place => ranks.get(place) ?? [])
}
