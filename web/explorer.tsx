import { ChevronDown, ChevronRight, ChevronsUpDown, Eye, Search, Star, Table2, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { TableId } from '../shared/schema.ts'
import { number, plural, rowCount, size } from './format.ts'
import { search as find } from './model.ts'
import { useStudio } from './studio.tsx'
import type { Group, SchemaSummary, Table } from './types.ts'
import { Empty, IconButton, SearchBox, TableName, Tabs } from './ui.tsx'

type Order = 'name' | 'rows' | 'links' | 'size'

const weight: Record<Exclude<Order, 'name'>, (table: Table) => number> = {
  rows: table => table.rows ?? -1,
  links: table => table.links.length,
  size: table => table.bytes ?? -1
}

const amount: Record<Exclude<Order, 'name'>, (table: Table) => string> = {
  rows: rowCount,
  links: table => number(table.links.length),
  size: table => size(table.bytes)
}

type Section = { key: string; label: string; icon: LucideIcon | Group['tone']; tables: Table[]; open: boolean }

const focus = (node: HTMLElement | null) => node?.focus()

const groupKey = (group: Group) => 'group:' + group.label

function Schemas({ schemas, show }: { schemas: SchemaSummary[]; show: (names: string[]) => void }) {
  const shown = schemas.filter(schema => schema.shown).map(schema => schema.name)
  return (
    <details className="schemas">
      <summary className="clip">Schemas: {shown.join(', ')}</summary>
      {schemas.map(schema => (
        <button
          type="button"
          key={schema.name}
          aria-pressed={schema.shown}
          disabled={schema.shown && shown.length === 1}
          onClick={() => show(schema.shown ? shown.filter(name => name !== schema.name) : [...shown, schema.name])}
        >
          {schema.name} <small>{schema.tables}</small>
        </button>
      ))}
    </details>
  )
}

type ExplorerProps = {
  search: RefObject<HTMLInputElement | null>
  pins: TableId[]
  togglePin: (id: TableId) => void
  showSchemas: (names: string[]) => void
}

export function Explorer({ search, pins, togglePin, showSchemas }: ExplorerProps) {
  const { db, route, table, go, open, toggleRail } = useStudio()
  const [term, setTerm] = useState('')
  const [order, setOrder] = useState<Order>('name')
  const [folds, setFolds] = useState<Record<string, boolean | undefined>>({})
  const tree = useRef<HTMLDivElement>(null)
  const here = route.at === 'group' ? route.group : (table?.group ?? null)
  const place = table ?? here
  const [seen, setSeen] = useState(place)

  if (seen !== place) {
    setSeen(place)
    if (here) setFolds({ ...folds, [groupKey(here)]: undefined })
  }

  useEffect(() => {
    const marked = tree.current?.querySelectorAll('[aria-current]') ?? []
    if (table) (marked[pins.includes(table.id) ? 1 : 0] ?? marked[0])?.scrollIntoView({ block: 'nearest' })
  }, [table, pins])

  const wanted = term.trim().toLowerCase()
  const ordered = order === 'name' ? db.tables : db.tables.toSorted((a, b) => weight[order](b) - weight[order](a))
  const list = find(ordered, wanted)

  function sections(): Section[] {
    if (wanted) return [{ key: 'matches', label: 'Matches', icon: Search, tables: list, open: true }]
    const pinned = pins.flatMap(id => db.byId.get(id) ?? [])
    const top: Section = { key: 'pinned', label: 'Pinned', icon: Star, tables: pinned, open: true }
    if (order !== 'name') {
      const inside = list.filter(({ group }) => group && group === here)
      return [
        top,
        ...(here ? [{ key: groupKey(here), label: here.label, icon: here.tone, tables: inside, open: true }] : []),
        { key: 'all', label: 'Tables', icon: Table2, tables: list, open: !here }
      ]
    }
    const tables = list.filter(({ view }) => !view)
    return [
      top,
      ...(db.groups.length
        ? db.groups.map(group => ({
            key: groupKey(group),
            label: group.label,
            icon: group.tone,
            tables: group.tables,
            open: group === here
          }))
        : [{ key: 'tables', label: 'Tables', icon: Table2, tables, open: true }]),
      { key: 'views', label: 'Views', icon: Eye, tables: list.filter(({ view }) => view), open: false }
    ]
  }

  function note(item: Table) {
    if (order !== 'name') return amount[order](item)
    const named = item.label.toLowerCase().includes(wanted)
    return named ? '' : item.fields.find(field => field.name.toLowerCase().includes(wanted))?.name
  }

  function choose(next: Table) {
    if (matchMedia('(max-width: 950px)').matches) toggleRail()
    go(route.at === 'rows' ? { at: 'rows', table: next, filters: [] } : { at: 'table', table: next })
  }

  return (
    <>
      <button type="button" ref={focus} className="scrim" aria-label="Close sidebar" onClick={toggleRail} />
      <aside className="explorer">
        <button type="button" className="database" onClick={() => open('connection')}>
          <img src="/logo.svg" width="30" height="30" alt="" />
          <span>
            <strong className="clip">{db.name}</strong>
            <small className="clip">
              {db.sample
                ? 'Sample · Connect a database'
                : db.engine + ' · ' + plural(db.tables.filter(({ view }) => !view).length, 'table')}
            </small>
          </span>
          <ChevronsUpDown size={15} />
        </button>
        <SearchBox
          ref={search}
          label="Search tables and fields"
          shortcut="⌘K"
          value={term}
          set={setTerm}
          onKeyDown={e => {
            const [first] = list
            if (e.key === 'Enter' && wanted && first) choose(first)
            if (e.key === 'Escape') setTerm('')
          }}
        />
        {db.schemas.length > 1 && <Schemas schemas={db.schemas} show={showSchemas} />}
        <Tabs
          label="Order"
          value={order}
          set={next => {
            setOrder(next)
            tree.current?.scrollTo({ top: 0 })
          }}
          items={[
            ['name', 'Name'],
            ['rows', 'Rows'],
            ['links', 'Links'],
            ['size', 'Size']
          ]}
        />
        <div className="tree" ref={tree}>
          {list.length === 0 && <Empty>No matching tables</Empty>}
          {sections().map(({ key, label, icon: Icon, tables, open: initial }) => {
            const unfolded = folds[key] ?? initial
            const Chevron = unfolded ? ChevronDown : ChevronRight
            return (
              tables.length > 0 && (
                <section key={key}>
                  <button
                    type="button"
                    className="section-title"
                    aria-expanded={unfolded}
                    onClick={() => setFolds({ ...folds, [key]: !unfolded })}
                  >
                    <Chevron size={13} />
                    {typeof Icon === 'string' ? <i className={'dot ' + Icon} /> : <Icon size={14} />}
                    <span className="clip">{label}</span>
                    <small>{tables.length}</small>
                  </button>
                  {unfolded &&
                    tables.map(item => (
                      <div className="item" key={item.id} aria-current={item === table || undefined}>
                        <button type="button" onClick={() => choose(item)}>
                          <TableName table={item} />
                          <small className="clip">{note(item)}</small>
                        </button>
                        <IconButton
                          icon={Star}
                          label={(pins.includes(item.id) ? 'Unpin ' : 'Pin ') + item.label}
                          aria-pressed={pins.includes(item.id)}
                          onClick={() => togglePin(item.id)}
                        />
                      </div>
                    ))}
                </section>
              )
            )
          })}
        </div>
      </aside>
    </>
  )
}
