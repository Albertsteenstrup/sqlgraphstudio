import { decode } from '../shared/text.ts'
import { isRule } from './filters.ts'
import type { Database, Filter, Route, Sort, Table } from './types.ts'

const path = (...parts: string[]) => '#/' + parts.map(encodeURIComponent).join('/')

export function formatRoute(route: Route): string {
  switch (route.at) {
    case 'overview':
      return path()
    case 'group':
      return path('group', route.group.label)
    case 'table':
      return path('table', route.table.label)
    case 'path':
      return path('table', route.table.label, 'to', route.to.label, String(route.choice))
    case 'rows': {
      const search = new URLSearchParams()
      for (const { rule, column, values } of route.filters)
        for (const value of values) search.append(`${rule}.${column}`, value)
      if (route.sort) search.append(`${route.sort.desc ? 'desc' : 'asc'}.${route.sort.column}`, '')
      return path('rows', route.table.label) + (search.size ? '?' + search : '')
    }
    case 'sql':
      return path('sql')
  }
}

function parseView(table: Table, search: string) {
  const filters: Filter[] = []
  let sort: Sort | undefined
  for (const [key, entries] of Map.groupBy(new URLSearchParams(search), ([name]) => name)) {
    const [rule = '', column = ''] = key.split(/\.(.*)/s)
    if (!table.fields.some(({ name }) => name === column)) continue
    if (isRule(rule)) filters.push({ column, rule, values: entries.map(([, value]) => value) })
    else if (rule === 'asc' || rule === 'desc') sort = { column, desc: rule === 'desc' }
  }
  return { filters, sort }
}

export function parseRoute(hash: string, db: Database): Route {
  const [address = '', search = ''] = hash.replace(/^#\/?/, '').split(/\?(.*)/s)
  const [kind, name = '', , target = '', choice] = address.split('/').map(decode)
  const table = db.byLabel.get(name)
  const to = db.byLabel.get(target)
  const group = db.groups.find(g => g.label === name)
  if (kind === 'sql') return { at: 'sql' }
  if (kind === 'group' && group) return { at: 'group', group }
  if (kind === 'rows' && table) return { at: 'rows', table, ...parseView(table, search) }
  if (kind === 'table' && table && to && to !== table) return { at: 'path', table, to, choice: Number(choice) || 0 }
  if (kind === 'table' && table) return { at: 'table', table }
  return { at: 'overview' }
}
