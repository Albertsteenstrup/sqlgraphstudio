import { ClusterSpec, type CatalogTable, type TableRef } from './schema.ts'

type Named = Pick<CatalogTable, 'schema' | 'name' | 'view'>

export const tableRef = ({ schema, name }: Named): TableRef => (schema === null ? name : [schema, name])

export function checkClusters(tables: readonly Named[], value: unknown): ClusterSpec {
  const { data, error } = ClusterSpec.safeParse(value)
  if (error) {
    const [issue] = error.issues
    const place = typeof issue?.path[0] === 'number' ? `Cluster ${issue.path[0] + 1}: ` : ''
    throw new Error(place + issue?.message)
  }
  const known = new Set(tables.filter(t => !t.view).map(t => JSON.stringify(tableRef(t))))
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
