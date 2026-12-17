import { decode } from '../shared/text.ts'
import type { Database, Route } from './types.ts'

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
      const match = new URLSearchParams(route.match.map(({ column, value }) => [column, value])).toString()
      const filter = route.filter ? ['has', route.filter.column, route.filter.value] : []
      return path('rows', route.table.label, ...filter) + (match && '?' + match)
    }
    case 'sql':
      return path('sql')
  }
}

export function parseRoute(hash: string, db: Database): Route {
  const [address = '', search = ''] = hash.replace(/^#\/?/, '').split(/\?(.*)/s)
  const [kind, name = '', , target = '', choice] = address.split('/').map(decode)
  const table = db.byLabel.get(name)
  const to = db.byLabel.get(target)
  const group = db.groups.find(g => g.label === name)
  if (kind === 'sql') return { at: 'sql' }
  if (kind === 'group' && group) return { at: 'group', group }
  if (kind === 'rows' && table)
    return {
      at: 'rows',
      table,
      match: [...new URLSearchParams(search)].map(([column, value]) => ({ column, value })),
      filter: table.fields.some(field => field.name === target) ? { column: target, value: choice ?? '' } : undefined
    }
  if (kind === 'table' && table && to && to !== table) return { at: 'path', table, to, choice: Number(choice) || 0 }
  if (kind === 'table' && table) return { at: 'table', table }
  return { at: 'overview' }
}
