import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { checkClusters } from '../shared/clusters.ts'
import { ClusterSpec, type Catalog } from '../shared/schema.ts'

const folder = new URL('../.local/clusters/', import.meta.url)
const fileOf = ({ key }: Catalog) => new URL(key + '.json', folder)

export async function withClusters(catalog: Catalog): Promise<Catalog> {
  const text = await readFile(fileOf(catalog), 'utf8').catch(() => null)
  return text === null ? catalog : { ...catalog, clusters: ClusterSpec.parse(JSON.parse(text)) }
}

export async function saveClusters(catalog: Catalog, value: unknown) {
  if (value === null) await rm(fileOf(catalog), { force: true })
  else {
    const spec = checkClusters(catalog.tables, value)
    await mkdir(folder, { recursive: true })
    await writeFile(fileOf(catalog), JSON.stringify(spec, null, 2))
  }
  return withClusters(catalog)
}
