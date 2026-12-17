import { ClusterSpec, type TableRef } from '../shared/schema.ts'
import type { Group, Table, Tone } from './types.ts'

const tones: Tone[] = ['teal', 'blue', 'grape', 'amber', 'rose', 'cyan', 'moss', 'coral']

const tableRef = ({ schema, name }: Table): TableRef => (schema === null ? name : [schema, name])

const byRef = (tables: readonly Table[]) =>
  new Map(tables.filter(t => !t.view).map(t => [JSON.stringify(tableRef(t)), t]))

type Section = Pick<Group, 'label' | 'tables'>

function toGroups(sections: Section[], rest: Table[]): Group[] {
  if (!sections.length) return []
  const used = new Set<string>()
  const unique = (label: string) => {
    let free = label
    for (let next = 2; used.has(free.toLowerCase()); next++) free = `${label} ${next}`
    used.add(free.toLowerCase())
    return free
  }
  const groups = sections.map(({ label, tables }, i): Group => ({
    label: unique(label),
    tables,
    tone: tones[i % tones.length] ?? 'plain',
    named: true
  }))
  if (rest.length) groups.push({ label: unique('Other tables'), tables: rest, tone: 'plain', named: false })
  return groups
}

function fromSpec(tables: readonly Table[], spec: ClusterSpec) {
  const free = byRef(tables)
  const take = (ref: TableRef) => {
    const key = JSON.stringify(ref)
    const table = free.get(key)
    free.delete(key)
    return table ? [table] : []
  }
  const sections = spec.map(({ label, tables: refs }) => ({ label, tables: refs.flatMap(take) }))
  return toGroups(
    sections.filter(s => s.tables.length),
    [...free.values()]
  )
}

const firstWord = ({ name }: Table) =>
  (name.split(/[_\-\s]+|(?<=[\p{Ll}\d])(?=\p{Lu})/u).find(Boolean) ?? name).toLowerCase()

function wordLabel(tables: Table[]) {
  const word = tables.map(firstWord).reduce((a, b) => (b.length < a.length ? b : a))
  return word.charAt(0).toUpperCase() + word.slice(1)
}

const bySize = (a: Section, b: Section) => b.tables.length - a.tables.length || a.label.localeCompare(b.label)

function automatic(tables: readonly Table[]) {
  if (tables.length <= 30) return []
  const [main, ...others] = [...Map.groupBy(tables, t => t.schema ?? '')]
    .map(([label, members]) => ({ label, tables: members }))
    .toSorted(bySize)
  const words = [...Map.groupBy(main?.tables ?? [], t => firstWord(t).replace(/s$/, '')).values()]
  const sections = [
    ...others,
    ...words.filter(w => w.length >= 3).map(members => ({ label: wordLabel(members), tables: members }))
  ].toSorted(bySize)
  return sections.length < 2 ? [] : toGroups(sections, words.filter(w => w.length < 3).flat())
}

export const groupTables = (tables: readonly Table[], spec: ClusterSpec | null): Group[] =>
  spec ? fromSpec(tables, spec) : automatic(tables)

export const clusterSpec = (groups: readonly Group[]): ClusterSpec =>
  groups.filter(g => g.named).map(({ label, tables }) => ({ label, tables: tables.map(tableRef) }))

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (cause) {
    throw new Error('This text is not valid JSON.', { cause })
  }
}

export function readClusters(tables: readonly Table[], text: string): ClusterSpec {
  const { data, error } = ClusterSpec.safeParse(parseJson(text))
  if (error) {
    const [issue] = error.issues
    const place = typeof issue?.path[0] === 'number' ? `Cluster ${issue.path[0] + 1}: ` : ''
    throw new Error(place + issue?.message)
  }
  const known = byRef(tables)
  const labels = new Set<string>()
  const used = new Set<string>()
  for (const cluster of data) {
    const label = cluster.label.toLowerCase()
    if (labels.has(label)) throw new Error(`The name "${cluster.label}" is used for two clusters.`)
    labels.add(label)
    for (const ref of cluster.tables) {
      const key = JSON.stringify(ref)
      if (!known.has(key)) throw new Error(`There is no table ${key}.`)
      if (used.has(key)) throw new Error(`The table ${key} is listed twice.`)
      used.add(key)
    }
  }
  return data
}

export const schemaText = (tables: readonly Table[]): string =>
  JSON.stringify(
    tables
      .filter(t => !t.view)
      .map(t => ({
        table: tableRef(t),
        columns: t.fields.map(f => f.name),
        primaryKey: t.fields.filter(f => f.pk).map(f => f.name),
        references: t.links
          .filter(l => l.out)
          .map(({ keys, other, target }) => ({ keys, table: tableRef(other), target }))
      }))
  )
