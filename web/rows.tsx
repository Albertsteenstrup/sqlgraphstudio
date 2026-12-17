import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, Redo2, Undo2, Waypoints, X } from 'lucide-react'
import type { RowEdit } from '../shared/schema.ts'
import { api, messageOf } from './api.ts'
import { Bar } from './bar.tsx'
import { ColumnMenu, type Place } from './column-menu.tsx'
import { applyEdits, matches, plan, type Change, type Step } from './edits.ts'
import { describe, pageSize, rowsQuery } from './filters.ts'
import { number, rowCount, textOf } from './format.ts'
import { Csv, Grid } from './grid.tsx'
import { useQuery } from './query.ts'
import { formatRoute } from './route.ts'
import { useStudio } from './studio.tsx'
import type { Edge, Route, Table } from './types.ts'
import { closePopup, Empty, IconButton, LinkRow, Notice, Popup } from './ui.tsx'

function linked(link: Edge, valueOf: (key: string) => unknown): Route | null {
  const values = link.keys.map(valueOf)
  if (values.some(value => value === null || value === undefined)) return null
  return {
    at: 'rows',
    table: link.other,
    filters: link.target.map((column, i) => ({ column, rule: 'only', values: [textOf(values[i])] }))
  }
}

type FollowProps = { table: Table; links: Edge[]; column: string; valueOf: (key: string) => unknown }

function Follow({ table, links, column, valueOf }: FollowProps) {
  const { go } = useStudio()
  const ways = links.flatMap(link => {
    const to = link.keys.includes(column) && linked(link, valueOf)
    return to ? [{ link, to }] : []
  })
  const [first] = ways
  if (!first) return null
  if (ways.length === 1)
    return (
      <a className="follow" href={formatRoute(first.to)} tabIndex={-1} title={'Open ' + first.link.other.label}>
        <ArrowUpRight size={13} />
      </a>
    )
  return (
    <Popup className="follow" tabIndex={-1} title="Open linked rows" face={<Waypoints size={13} />}>
      {ways.map(({ link, to }) => (
        <LinkRow
          key={`${link.id}${link.out}`}
          table={table}
          link={link}
          onClick={e => {
            closePopup(e)
            go(to)
          }}
        />
      ))}
    </Popup>
  )
}

function Page({ place }: { place: Place }) {
  const { db, go } = useStudio()
  const { table, filters } = place
  const address = formatRoute({ at: 'rows', ...place })
  const [stored, setPage] = useState({ address, page: 0 })
  const page = stored.address === address ? stored.page : 0
  const { request, loading, error, data, change } = useQuery(rowsQuery(db.engine, table, place, page))

  const [history, setHistory] = useState<{ past: Step[]; future: Step[] }>({ past: [], future: [] })
  const [pending, setPending] = useState<RowEdit[]>([])
  const [problem, setProblem] = useState('')
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const links = useMemo(() => {
    const back = table.links.filter(link => link.other === table)
    return [...table.links, ...back.map(link => ({ ...link, keys: link.target, target: link.keys, out: false }))]
  }, [table])
  const columns = data?.columns ?? table.fields.map(({ name }) => name)
  const rows = applyEdits(columns, data?.rows.slice(0, pageSize) ?? [], pending)
  const offset = page * pageSize
  const last = offset + rows.length
  const editable = new Set(table.fields.filter(field => field.editable).map(({ name }) => name))

  async function save(edits: RowEdit[]) {
    setProblem('')
    setPending(now => [...now, ...edits])
    const turn = queue.current.then(() => api('edit', { table: { schema: table.schema, name: table.name }, edits }))
    queue.current = turn.catch(() => {})
    try {
      const saved = await turn
      change(now => now.map(row => saved[edits.findIndex(({ key }) => matches(columns, row, key))] ?? row))
    } catch (reason) {
      setProblem(messageOf(reason))
      throw reason
    } finally {
      setPending(now => now.filter(edit => !edits.includes(edit)))
    }
  }

  function write(changes: Change[]) {
    try {
      const step = plan(table, columns, rows, changes)
      if (!step.redo.length) return
      setHistory(({ past }) => ({ past: [...past, step], future: [] }))
      save(step.redo).catch(() => setHistory(now => ({ ...now, past: now.past.filter(each => each !== step) })))
    } catch (reason) {
      setProblem(messageOf(reason))
    }
  }

  function replay(way: 'undo' | 'redo') {
    const { past, future } = history
    const step = (way === 'undo' ? past : future).at(-1)
    if (!step) return
    setHistory(
      way === 'undo'
        ? { past: past.slice(0, -1), future: [...future, step] }
        : { past: [...past, step], future: future.slice(0, -1) }
    )
    save(step[way]).catch(() => {})
  }

  return (
    <>
      <Bar>
        {editable.size > 0 && (
          <>
            <IconButton icon={Undo2} label="Undo" disabled={!history.past.length} onClick={() => replay('undo')} />
            <IconButton icon={Redo2} label="Redo" disabled={!history.future.length} onClick={() => replay('redo')} />
          </>
        )}
        <Csv data={loading ? null : { columns, rows }} name={table.label} />
      </Bar>
      <div className="row-tools">
        {filters.map(filter => (
          <button
            type="button"
            className="chip"
            key={filter.column + filter.rule}
            title="Remove this filter"
            onClick={() => go({ at: 'rows', ...place, filters: filters.filter(other => other !== filter) })}
          >
            <span className="clip">{describe(filter)}</span>
            <X size={12} />
          </button>
        ))}
        <div className="pager">
          {!editable.size && (
            <span title="To edit, use PostgreSQL, a table with a primary key and a user that may update it.">
              Read-only
            </span>
          )}
          {!loading && rows.length > 0 && (
            <span>
              {number(offset + 1)}–{number(last)}
              {!filters.length && (table.rows ?? 0) >= last && ' of ' + rowCount(table)}
            </span>
          )}
          <IconButton
            icon={ChevronLeft}
            label="Previous rows"
            disabled={!page}
            onClick={() => setPage({ address, page: page - 1 })}
          />
          <IconButton
            icon={ChevronRight}
            label="Next rows"
            disabled={loading || (data?.rows.length ?? 0) <= pageSize}
            onClick={() => setPage({ address, page: page + 1 })}
          />
        </div>
      </div>
      <Notice>{error ?? problem}</Notice>
      <div className="row-body" aria-busy={loading}>
        <Grid
          place={request}
          columns={columns}
          rows={rows}
          types={new Map(table.fields.map(({ name, type }) => [name, type]))}
          offset={offset}
          sort={place.sort}
          renderMenu={column => <ColumnMenu place={place} column={column} />}
          renderLinks={(row, column) => (
            <Follow table={table} links={links} column={column} valueOf={key => row[columns.indexOf(key)]} />
          )}
          sheet={loading || !editable.size ? undefined : { editable: column => editable.has(column), write, replay }}
          empty={
            !error && (
              <Empty>{loading ? 'Loading rows…' : filters.length ? 'No rows match.' : 'This table has no rows.'}</Empty>
            )
          }
        />
      </div>
    </>
  )
}

export const Rows = ({ place }: { place: Place }) => <Page key={place.table.id} place={place} />
