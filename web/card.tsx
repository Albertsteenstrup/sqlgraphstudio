import { ChevronDown, Layers2, ListPlus, Rows3 } from 'lucide-react'
import { useState } from 'react'
import { number, percent, plural, rowCount, short, size } from './format.ts'
import type { Card, Face } from './layout.ts'
import { search } from './model.ts'
import { useStudio } from './studio.tsx'
import type { Edge, Field, Group, Neighbor, Table } from './types.ts'
import { Empty, FieldRow, IconButton, LinkRow, SearchBox, TableIcon, Tabs, warm } from './ui.tsx'

const rowsText = (table: Table) => {
  if (table.rows === null) return table.view ? 'View' : 'Rows not counted'
  return rowCount(table) + (table.rows === 1 ? ' row' : ' rows')
}

function groupText({ tables }: Group) {
  const counted = tables.filter(table => table.rows !== null)
  const rows = counted.reduce((sum, table) => sum + (table.rows ?? 0), 0)
  const about = counted.some(table => table.estimated) ? '≈' : ''
  return plural(tables.length, 'table') + (counted.length ? ` · ${about}${short(rows)} rows` : '')
}

const holderKeys = (edge: Edge) => (edge.out ? edge.keys : edge.target).join(', ')

function LinkSummary({ center, table, links }: { center: Table; table: Table; links: Edge[] }) {
  const [first] = links
  if (!first) return null
  const keys = holderKeys(first)
  const share = first.filled === null ? '100%' : percent(first.filled)
  const holder = first.out ? center : table
  return (
    <small
      className="summary"
      title={share === '100%' ? keys : `${keys} has a value in ${share} of ${holder.label} rows`}
    >
      <span className="clip">{keys}</span>
      {share !== '100%' && ' · ' + share}
      {links.length > 1 && <span title={links.slice(1).map(holderKeys).join('\n')}> +{links.length - 1}</span>}
    </small>
  )
}

function Summary({ face }: { face: Face }) {
  switch (face.is) {
    case 'group':
      return <small className="summary">{groupText(face.group)}</small>
    case 'table':
      return <small className="summary">{rowsText(face.table)}</small>
    case 'main': {
      const own = face.table.links.filter(link => link.other === face.table).length
      return (
        <small className="summary">
          {rowsText(face.table)}
          {own > 0 && ' · ' + plural(own, 'self link')}
        </small>
      )
    }
    case 'neighbor':
      return <LinkSummary {...face} />
    case 'step':
      return face.keys.map(key => (
        <code key={key} className="clip" title={key}>
          {key}
        </code>
      ))
    case 'far':
    case 'more':
      return null
  }
}

export type Heat = 'card' | Table[] | null

function Contents({ table, heat }: { table: Table; heat: (heat: Heat) => void }) {
  const { go } = useStudio()
  const [tab, setTab] = useState<'fields' | 'links'>('fields')
  const [filter, setFilter] = useState<string | null>(null)
  const { fields, links } = table
  const numbers = [
    [size(table.bytes), 'Size'],
    [rowCount(table), 'Rows'],
    [number(fields.length), 'Fields'],
    [number(links.length), 'Links']
  ]
  const linksOf = (field: string) => links.filter(link => link.keys.includes(field))
  const fieldRows = (list: Field[]) =>
    list.map(field => (
      <FieldRow
        key={field.name}
        field={field}
        show={() => {
          heat(null)
          setTab('links')
          setFilter(field.name)
        }}
        heat={on => heat(on ? linksOf(field.name).map(link => link.other) : null)}
      />
    ))
  const linkRows = (list: Edge[]) =>
    list.map(link => (
      <LinkRow
        key={link.id}
        table={table}
        link={link}
        onClick={() => {
          heat(null)
          go({ at: 'table', table: link.other })
        }}
        {...warm(on => heat(on ? [link.other] : null))}
      />
    ))
  const chosen = fields.find(field => field.name === filter)
  const chips =
    tab === 'fields'
      ? [
          { label: 'Primary key', items: fieldRows(fields.filter(field => field.pk)) },
          { label: 'Foreign keys', items: fieldRows(fields.filter(field => field.fk)) },
          { label: 'Other fields', items: fieldRows(fields.filter(field => !field.pk && !field.fk)) }
        ]
      : chosen
        ? [{ label: chosen.name, items: linkRows(linksOf(chosen.name)) }]
        : [
            { label: 'References', items: linkRows(links.filter(link => link.out && link.other !== table)) },
            { label: 'Self links', items: linkRows(links.filter(link => link.other === table)) },
            { label: 'Referenced by', items: linkRows(links.filter(link => !link.out)) }
          ]
  const all = tab === 'fields' ? fieldRows(fields) : chips.flatMap(chip => chip.items)
  return (
    <>
      <dl>
        {numbers.map(([value, name]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Tabs
        label={'Contents of ' + table.label}
        value={tab}
        set={next => {
          setTab(next)
          setFilter(null)
        }}
        items={[
          ['fields', 'Fields'],
          ['links', 'Links']
        ]}
      />
      <div className="chips">
        {chips
          .filter(({ items }) => items.length)
          .map(({ label, items }) => (
            <button
              type="button"
              key={label}
              aria-pressed={label === filter}
              onClick={() => setFilter(label === filter ? null : label)}
            >
              {label} {items.length}
            </button>
          ))}
      </div>
      <div className="list" key={tab + filter}>
        {chips.find(chip => chip.label === filter)?.items ?? all}
        {!all.length && <Empty>No {tab}</Empty>}
      </div>
      <footer>
        <button type="button" onClick={() => go({ at: 'rows', table, filters: [] })}>
          <Rows3 size={14} />
          View rows
        </button>
      </footer>
    </>
  )
}

function Rest({ center, rest }: { center: Table; rest: Neighbor[] }) {
  const { go } = useStudio()
  const [term, setTerm] = useState('')
  const links = new Map(rest.map(({ table, links: [first] }) => [table, first]))
  const found = search([...links.keys()], term)
  return (
    <>
      <SearchBox label="Search these tables" value={term} set={setTerm} />
      <div className="list">
        {found.map(table => {
          const link = links.get(table)
          return link && <LinkRow key={link.id} table={center} link={link} onClick={() => go({ at: 'table', table })} />
        })}
        {!found.length && <Empty>No matches</Empty>}
      </div>
    </>
  )
}

const labelOf = (face: Face) => {
  if (face.is === 'group') return face.group.label
  return face.is === 'more' ? `+${face.rest.length} more` : face.table.label
}

function CardIcon({ face }: { face: Face }) {
  if (face.is === 'group') return <Layers2 size={17} className={'tone ' + face.group.tone} />
  return face.is === 'more' ? <ListPlus size={15} /> : <TableIcon table={face.table} />
}

type CardViewProps = { card: Card; toggle: () => void; heat: (heat: Heat) => void }

export function CardView({ card: { face, open }, toggle, heat }: CardViewProps) {
  const { go } = useStudio()
  const label = labelOf(face)
  const folds = face.is === 'main' || face.is === 'more'
  function choose() {
    heat(null)
    if (face.is === 'group') go({ at: 'group', group: face.group })
    else if (face.is === 'main' || face.is === 'more') toggle()
    else go({ at: 'table', table: face.table })
  }
  return (
    <>
      <header>
        <CardIcon face={face} />
        <div>
          <button
            type="button"
            className="title"
            title={'table' in face ? face.table.id : label}
            onClick={choose}
            {...warm(on => heat(on ? 'card' : null))}
            {...(folds && { 'aria-expanded': open })}
          >
            <span className="clip">{label}</span>
            {folds && <ChevronDown size={14} />}
          </button>
          {!open && <Summary face={face} />}
        </div>
        {face.is === 'neighbor' && (
          <IconButton
            icon={ChevronDown}
            label={(open ? 'Collapse ' : 'Expand ') + label}
            aria-expanded={open}
            onClick={toggle}
          />
        )}
      </header>
      {open && face.is === 'more' && <Rest center={face.center} rest={face.rest} />}
      {open && 'table' in face && <Contents table={face.table} heat={heat} />}
    </>
  )
}
