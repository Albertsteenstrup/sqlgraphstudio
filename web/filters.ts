import { quote } from '../shared/text.ts'
import type { Database, Filter, Rule, Sort, Table } from './types.ts'

export const pageSize = 50

export const conditions = {
  empty: { label: 'Is empty', inputs: 0 },
  filled: { label: 'Is not empty', inputs: 0 },
  contains: { label: 'Text contains', inputs: 1 },
  lacks: { label: 'Text does not contain', inputs: 1 },
  starts: { label: 'Text starts with', inputs: 1 },
  ends: { label: 'Text ends with', inputs: 1 },
  is: { label: 'Is equal to', inputs: 1 },
  not: { label: 'Is not equal to', inputs: 1 },
  more: { label: 'Greater than', inputs: 1 },
  least: { label: 'Greater than or equal to', inputs: 1 },
  less: { label: 'Less than', inputs: 1 },
  most: { label: 'Less than or equal to', inputs: 1 },
  between: { label: 'Is between', inputs: 2 }
} as const

export type Condition = keyof typeof conditions

export const isCondition = (rule: string): rule is Condition => Object.hasOwn(conditions, rule)
export const isRule = (rule: string): rule is Rule => rule === 'only' || rule === 'except' || isCondition(rule)

export const blank = '(Blanks)'

export function describe({ column, rule, values }: Filter) {
  if (!isCondition(rule)) return `${column} ${rule === 'only' ? '=' : '≠'} ${values.map(v => v || blank).join(', ')}`
  const { label, inputs } = conditions[rule]
  return `${column}: ${label.toLowerCase()} ${values.slice(0, inputs).join(' and ')}`.trim()
}

const withoutEquality = /^(any|json|xml|point|polygon)\b/

const asText = (column: string) => `CAST(${quote(column)} AS TEXT)`
const isBlank = (column: string) => `(${quote(column)} IS NULL OR ${asText(column)} = '')`

function statement(engine: Database['engine'], table: Table) {
  const params: string[] = []
  const bind = (value: string) => {
    params.push(value)
    return engine === 'PostgreSQL' ? '$' + params.length : '?'
  }
  const own = (column: string) =>
    withoutEquality.test(table.fields.find(f => f.name === column)?.type ?? '') ? asText(column) : quote(column)
  const like = (column: string, before: string, value: string, after: string) =>
    `LOWER(${asText(column)}) LIKE LOWER(${bind(before + value.replace(/[\\%_]/g, '\\$&') + after)}) ESCAPE '\\'`

  function listed(column: string, values: string[]) {
    const filled = values.filter(Boolean).map(bind)
    const parts = filled.length ? [`${own(column)} IN (${filled.join(', ')})`] : []
    return `(${(values.includes('') ? [...parts, isBlank(column)] : parts).join(' OR ')})`
  }

  function clause({ column, rule, values }: Filter): string {
    const [first = '', second = ''] = values
    const compare = (sign: string) => `${own(column)} ${sign} ${bind(first)}`
    switch (rule) {
      case 'only':
        return listed(column, values)
      case 'except':
        return listed(column, values) + ' IS NOT TRUE'
      case 'empty':
        return isBlank(column)
      case 'filled':
        return 'NOT ' + isBlank(column)
      case 'contains':
        return like(column, '%', first, '%')
      case 'lacks':
        return `(${like(column, '%', first, '%')}) IS NOT TRUE`
      case 'starts':
        return like(column, '', first, '%')
      case 'ends':
        return like(column, '%', first, '')
      case 'is':
        return compare('=')
      case 'not':
        return `(${compare('=')}) IS NOT TRUE`
      case 'more':
        return compare('>')
      case 'least':
        return compare('>=')
      case 'less':
        return compare('<')
      case 'most':
        return compare('<=')
      case 'between':
        return `${compare('>=')} AND ${own(column)} <= ${bind(second)}`
    }
  }
  const where = (filters: Filter[]) => (filters.length ? ' WHERE ' + filters.map(clause).join(' AND ') : '')
  return { params, own, where }
}

type View = { filters: Filter[]; sort?: Sort | undefined }

export function rowsQuery(engine: Database['engine'], table: Table, { filters, sort }: View, page: number) {
  const { params, own, where } = statement(engine, table)
  const order = table.fields.filter(f => f.pk && f.name !== sort?.column).map(f => quote(f.name))
  if (sort) order.unshift(`${own(sort.column)} ${sort.desc ? 'DESC' : 'ASC'} NULLS LAST`)
  const ordering = order.length ? ' ORDER BY ' + order.join(', ') : ''
  const sql = `SELECT * FROM ${table.id}${where(filters)}${ordering} LIMIT ${pageSize + 1} OFFSET ${page * pageSize}`
  return { sql, params }
}

export function valuesQuery(engine: Database['engine'], table: Table, column: string, others: Filter[], term: string) {
  const { params, where } = statement(engine, table)
  const filters: Filter[] = term ? [...others, { column, rule: 'contains', values: [term] }] : others
  const rows = `SELECT ${quote(column)} FROM ${table.id}${where(filters)} LIMIT 100000`
  const sql = `SELECT ${asText(column)} FROM (${rows}) AS part GROUP BY 1 ORDER BY COUNT(*) DESC, 1`
  return { sql, params }
}
