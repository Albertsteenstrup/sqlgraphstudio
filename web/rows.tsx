import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { Parameter, QueryResult } from '../shared/schema.ts'
import { quote } from '../shared/text.ts'
import { api, messageOf } from './api.ts'
import { Bar } from './bar.tsx'
import { between, number, rowCount } from './format.ts'
import { Csv, Grid, textOf, Value, type Sort } from './grid.tsx'
import { formatRoute } from './route.ts'
import { useStudio } from './studio.tsx'
import type { Database, Edge, Match, Route, Table } from './types.ts'
import { Empty, IconButton, LinkRow, Notice, SearchBox } from './ui.tsx'

const pageSize = 50

type View = { place: string; page: number; sort: Sort | null; selected: number | null }
type Place = Omit<Extract<Route, { at: 'rows' }>, 'at'>
type Answer = { request: string } & ({ data: QueryResult } | { error: string })

const asText = (name: string) => `CAST(${quote(name)} AS TEXT)`

function pageQuery(engine: Database['engine'], { table, match, filter }: Place, { page, sort }: View) {
  const params: Parameter[] = []
  const bind = (value: string) => {
    params.push(value)
    return engine === 'PostgreSQL' ? '$' + params.length : '?'
  }
  const untyped = (name: string) => engine === 'SQLite' && table.fields.find(f => f.name === name)?.type === 'any'
  const clauses = match.map(m => `${untyped(m.column) ? asText(m.column) : quote(m.column)} = ${bind(m.value)}`)
  if (filter?.value) {
    const pattern = bind('%' + filter.value.replace(/[\\%_]/g, '\\$&') + '%')
    clauses.push(`LOWER(${asText(filter.column)}) LIKE LOWER(${pattern}) ESCAPE '\\'`)
  }
  const order = table.fields.filter(f => f.pk && f.name !== sort?.column).map(f => quote(f.name))
  if (sort) order.unshift(quote(sort.column) + (sort.desc ? ' DESC' : ' ASC'))
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : ''
  const ordering = order.length ? ' ORDER BY ' + order.join(', ') : ''
  const sql = `SELECT * FROM ${table.id}${where}${ordering} LIMIT ${pageSize + 1} OFFSET ${page * pageSize}`
  return { sql, params }
}

function follow(link: Edge, valueOf: (key: string) => unknown): Route | null {
  const match = link.target.map((column, i) => ({ column, value: valueOf(link.keys[i] ?? '') ?? null }))
  if (match.some(m => m.value === null)) return null
  return { at: 'rows', table: link.other, match: match.map(m => ({ ...m, value: textOf(m.value) })) }
}

type RecordProps = { table: Table; columns: string[]; row: unknown[]; position: number; close: () => void }

function Record({ table, columns, row, position, close }: RecordProps) {
  const { go } = useStudio()
  const back = table.links
    .filter(l => l.other === table)
    .map(l => ({ ...l, keys: l.target, target: l.keys, out: false }))
  const links = [...table.links, ...back].flatMap(link => {
    const to = follow(link, key => row[columns.indexOf(key)])
    return to ? [{ link, to }] : []
  })
  return (
    <aside className="record" aria-label={'Row ' + number(position)}>
      <header className="line">
        <h2>Row {number(position)}</h2>
        <span className="push" />
        <IconButton icon={X} label="Close record" onClick={close} />
      </header>
      {links.length > 0 && (
        <section>
          <small>Follow</small>
          <div>
            {links.map(({ link, to }) => (
              <LinkRow key={`${link.id}${link.out}`} table={table} link={link} onClick={() => go(to)} />
            ))}
          </div>
        </section>
      )}
      <dl>
        {columns.map((name, i) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>
              <Value value={row[i]} />
            </dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}

function Page({ table, match, filter }: Place) {
  const { db, go, swap } = useStudio()
  const { column, value: term } = filter ?? { column: table.fields[0]?.name ?? '', value: '' }
  const place = formatRoute({ at: 'rows', table, match, filter })
  const fresh: View = { place, page: 0, sort: null, selected: null }
  const [stored, setView] = useState(fresh)
  const view = stored.place === place ? stored : fresh
  const { selected } = view
  const select = (index: number | null) => setView({ ...view, selected: index })
  const [answer, setAnswer] = useState<Answer | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const request = JSON.stringify(pageQuery(db.engine, { table, match, filter }, view))
  const wait = term ? 220 : 0

  useEffect(() => {
    let late = false
    const timer = setTimeout(async () => {
      const next = await api('query', JSON.parse(request)).then(
        data => ({ request, data }),
        (error: unknown) => ({ request, error: messageOf(error) })
      )
      if (!late) setAnswer(next)
    }, wait)
    return () => {
      late = true
      clearTimeout(timer)
    }
  }, [request, wait])

  function change(patch: Partial<View>) {
    grid.current?.scrollTo({ top: 0 })
    setView({ ...view, page: 0, selected: null, ...patch })
  }
  function contain(next: Match[number]) {
    const to: Route = { at: 'rows', table, match, filter: next }
    change({ place: formatRoute(to) })
    swap(to)
  }
  const loading = answer?.request !== request
  const error = !loading && 'error' in answer ? answer.error : null
  const result = answer && 'data' in answer ? answer.data : null
  const columns = result?.columns ?? table.fields.map(f => f.name)
  const rows = result?.rows.slice(0, pageSize) ?? []
  const row = selected === null ? null : rows[selected]
  const offset = view.page * pageSize
  const last = offset + rows.length
  const filtered = match.length > 0 || term !== ''

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (selected === null || (event.target instanceof Element && event.target.closest('input, select, dialog'))) return
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (event.key === 'Escape') select(null)
    if (!step) return
    event.preventDefault()
    select(between(0, selected + step, rows.length - 1))
  })
  useEffect(() => {
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  function href(name: string, value: unknown) {
    const link = table.links.find(l => l.out && l.keys.length === 1 && l.keys[0] === name)
    const to = link && follow(link, () => value)
    return to ? formatRoute(to) : undefined
  }

  return (
    <>
      <Bar>
        <Csv data={loading ? null : { columns, rows }} name={table.label} />
      </Bar>
      <div className="row-tools">
        <select
          aria-label="Filter column"
          value={column}
          onChange={e => contain({ column: e.target.value, value: term })}
        >
          {table.fields.map(f => (
            <option key={f.name}>{f.name}</option>
          ))}
        </select>
        <SearchBox label="Contains…" value={term} set={value => contain({ column, value })} />
        {match.map(entry => (
          <button
            type="button"
            className="chip"
            key={entry.column}
            title="Remove this filter"
            onClick={() => go({ at: 'rows', table, match: match.filter(other => other !== entry), filter })}
          >
            <span className="clip">
              {entry.column} = {entry.value}
            </span>
            <X size={12} />
          </button>
        ))}
        <div className="pager">
          {!loading && rows.length > 0 && (
            <span>
              {number(offset + 1)}–{number(last)}
              {!filtered && (table.rows ?? 0) >= last && ' of ' + rowCount(table)}
            </span>
          )}
          <IconButton
            icon={ChevronLeft}
            label="Previous rows"
            disabled={!view.page}
            onClick={() => change({ page: view.page - 1 })}
          />
          <IconButton
            icon={ChevronRight}
            label="Next rows"
            disabled={loading || (result?.rows.length ?? 0) <= pageSize}
            onClick={() => change({ page: view.page + 1 })}
          />
        </div>
      </div>
      <Notice>{error}</Notice>
      <div className="row-body" aria-busy={loading}>
        <Grid
          ref={grid}
          columns={columns}
          rows={rows}
          types={new Map(table.fields.map(f => [f.name, f.type]))}
          offset={offset}
          sorting={{ sort: view.sort, set: sort => change({ sort }) }}
          selection={{ index: selected, pick: index => !loading && select(index) }}
          href={href}
          empty={
            !error && (
              <Empty>{loading ? 'Loading rows…' : filtered ? 'No rows match.' : 'This table has no rows.'}</Empty>
            )
          }
        />
        {row && selected !== null && (
          <Record
            table={table}
            columns={columns}
            row={row}
            position={offset + selected + 1}
            close={() => {
              grid.current?.querySelector<HTMLElement>('[aria-selected=true] button')?.focus()
              select(null)
            }}
          />
        )}
      </div>
    </>
  )
}

export const Rows = ({ table, match, filter }: Place) => (
  <Page key={formatRoute({ at: 'rows', table, match })} table={table} match={match} filter={filter} />
)
