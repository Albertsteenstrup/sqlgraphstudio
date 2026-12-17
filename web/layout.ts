import { between } from './format.ts'
import { mapLinks, neighbors } from './model.ts'
import type { Edge, Group, Neighbor, Table } from './types.ts'

export type Point = { x: number; y: number }
export type Size = { width: number; height: number }
type Box = Point & Size

export type Face =
  | { is: 'group'; group: Group }
  | { is: 'table'; table: Table }
  | { is: 'main'; table: Table }
  | { is: 'neighbor'; center: Table; table: Table; links: Edge[] }
  | { is: 'more'; center: Table; rest: Neighbor[] }
  | { is: 'far'; table: Table }
  | { is: 'step'; table: Table; keys: string[] }

type Link = { start: Table; edges: Edge[]; out: boolean; line: string; at: Point; angle: number }
type Head = { label: string; count: number; shown: number; tone: 'out' | 'in' | 'far' }
type Item = { id: string; face: Face }

export type Card = Item & Box & { open: boolean; head: Head | null; link: Link | null }
type Port = Point & { side: 1 | -1 }
type Wire = { from: string; to: string; line: string; start: Port; end: Port; count: number; rest: boolean }
export type Scene = Box & { cards: Card[]; wires: Wire[] }

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length
const centered = (width: number, height: number): Box => ({ x: -width / 2, y: -height / 2, width, height })

const openSize = (list: number): Size => ({ width: 354, height: between(250, 196 + list, 438) })
const most = 6
const far: Size = { width: 184, height: 30 }
const curve = (from: Point, to: Point, x: number) => `C${x} ${from.y} ${x} ${to.y} ${to.x} ${to.y}`
const middleOf = ({ y, height }: Box) => y + height / 2
export const footing = 60

function connect(from: Box, to: Box, start: Table, edges: Edge[], out: boolean): Link {
  const right = to.x > from.x
  const middle = middleOf(from)
  const target = middleOf(to)
  const span = from.height / 2 - 5
  const a = { x: right ? from.x + from.width : from.x, y: middle + between(-span, (target - middle) * 0.48, span) }
  const b = { x: right ? to.x : to.x + to.width, y: target }
  return {
    start,
    edges,
    out,
    line: `M${a.x} ${a.y}L${b.x} ${b.y}`,
    at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + (out ? 0 : 180)
  }
}

export function tableScene(table: Table, opened: readonly string[], width: number, ringed = true): Scene {
  const sides = neighbors(table)
  const id = String(table.index)
  const open = opened.includes(id)
  const size = open
    ? openSize(listHeight(table))
    : { width: between(222, 64 + table.label.length * 7.4, 320), height: 48 }
  const main: Card = {
    id,
    face: { is: 'main', table },
    open,
    head: null,
    link: null,
    ...centered(size.width, size.height)
  }
  const free = (width - size.width) / 2 - (ringed ? 320 : 104)
  const slim = sides.out.length > 0 && sides.in.length > 0 && { width: between(232, free, 274) }
  const reach = ringed ? size.width / 2 + 64 : between(size.width / 2 + 56, width / 2 - 302, 278)

  function column(side: Neighbor[], out: boolean) {
    const shown = side.slice(0, side.length > most ? most - 1 : most)
    const rest = side.slice(shown.length)
    const items: Item[] = shown.map(({ table: other, links }) => ({
      id: other.index + (!out && sides.out.some(n => n.table === other) ? '-in' : ''),
      face: { is: 'neighbor', center: table, table: other, links }
    }))
    if (rest.length) items.push({ id: out ? 'more-out' : 'more-in', face: { is: 'more', center: table, rest } })
    const sized = items.map(item => {
      const unfolded = opened.includes(item.id)
      return {
        ...item,
        open: unfolded,
        ...neighborSize(item.face, unfolded),
        ...(!unfolded && slim)
      }
    })
    const stack = sized.reduce((sum, { height }) => sum + height, 0)
    const gap = between(22, (550 - stack) / Math.max(1, sized.length - 1), 60)
    let y = -(stack + gap * (sized.length - 1)) / 2
    return sized.map((item, i): Card => {
      const box = { x: out ? -reach - item.width : reach, y, width: item.width, height: item.height }
      y += item.height + gap
      const head: Head | null = i
        ? null
        : out
          ? { label: 'References', count: side.length, shown: side.length, tone: 'out' }
          : { label: 'Referenced by', count: side.length, shown: side.length, tone: 'in' }
      const edges = item.face.is === 'neighbor' ? item.face.links : []
      return { ...item, ...box, head, link: connect(main, box, table, edges, out) }
    })
  }

  const known = new Set([table, ...sides.out.map(n => n.table), ...sides.in.map(n => n.table)])
  const halves = [true, false].map(out => {
    const near = column(out ? sides.out : sides.in, out)
    const beyond = ringed ? ring(near, known, out) : []
    return { near, beyond, wires: bonds(near, beyond, out ? -1 : 1) }
  })
  const cards = [main, ...halves.flatMap(half => half.near), ...halves.flatMap(half => half.beyond)]
  const margin = halves.every(half => half.beyond.length) ? 20 : 48
  const left = Math.min(...cards.map(card => card.x)) - margin
  const right = Math.max(...cards.map(card => card.x + card.width)) + margin
  if (halves.some(half => half.beyond.length) && width / (right - left) < 0.8)
    return tableScene(table, opened, width, false)
  const down = Math.max(290, ...cards.map(({ y }) => 46 - y))
  return {
    x: left,
    y: -down,
    width: right - left,
    height: down * 2,
    cards,
    wires: halves.flatMap(half => half.wires)
  }
}

function ring(side: readonly Card[], known: Set<Table>, out: boolean): Card[] {
  const lists = side.map(({ face }) => {
    if (face.is !== 'neighbor') return []
    const linked = neighbors(face.table)
    return [...linked.out, ...linked.in].map(({ table }) => table).filter(table => !known.has(table))
  })
  const turns = Array.from({ length: Math.max(0, ...lists.map(list => list.length)) }, (_, turn) =>
    lists.flatMap(list => list[turn] ?? [])
  )
  const all = [...new Set(turns.flat())]
  const shown = all.slice(0, 10)
  for (const table of shown) known.add(table)
  const edge = Math.max(...side.map(({ x, width }) => Math.max(-x, x + width))) + 56
  const pitch = between(38, 520 / shown.length, 60)
  return shown
    .map(table => ({ table, pull: mean(side.flatMap((card, i) => (lists[i]?.includes(table) ? middleOf(card) : []))) }))
    .toSorted((a, b) => a.pull - b.pull)
    .map(({ table }, i) => ({
      id: String(table.index),
      face: { is: 'far', table },
      open: false,
      head: i ? null : { label: 'One step further', count: all.length, shown: shown.length, tone: 'far' },
      link: null,
      x: out ? -edge - far.width : edge,
      y: (i - (shown.length - 1) / 2) * pitch - far.height / 2,
      ...far
    }))
}

function bonds(near: readonly Card[], beyond: readonly Card[], side: 1 | -1): Wire[] {
  const cards = [...near, ...beyond]
  const tables = cards.map(({ face }) => (face.is === 'neighbor' || face.is === 'far' ? [face.table] : []))
  return mapLinks(tables).flatMap(({ from, to, count, strong }) => {
    const [a, b] = [cards[from], cards[to]]
    const level = from < near.length && to < near.length
    if (!a || !b || (from >= near.length && to >= near.length)) return []
    const port = (card: Card, inner: boolean): Port => {
      const facing = inner ? side : side === 1 ? -1 : 1
      return { x: facing === 1 ? card.x + card.width : card.x, y: middleOf(card), side: facing }
    }
    const start = port(a, from < near.length)
    const end = port(b, to < near.length)
    const bend = level ? start.x + side * (18 + Math.abs(end.y - start.y) * 0.09) : (start.x + end.x) / 2
    const line = `M${start.x} ${start.y}` + curve(start, end, bend)
    return [{ from: a.id, to: b.id, count, rest: strong || !level, line, start, end }]
  })
}

function neighborSize(face: Face, open: boolean): Size {
  if (!open) return { width: 274, height: 54 }
  if (face.is === 'more') return openSize(face.rest.length * 52 - 70)
  return openSize(face.is === 'neighbor' ? listHeight(face.table) : 0)
}

const listHeight = ({ fields, links }: Table) => Math.max(fields.length * 31, links.length * 52) + 20

export function pathScene(start: Table, path: readonly Edge[]): Scene {
  const tables = [start, ...path.map(edge => edge.other)]
  const pitch = 340
  const cards: Card[] = []
  tables.forEach((table, i) => {
    const before = path[i - 1]
    const keys = [...new Set([...(before?.target ?? []), ...(path[i]?.keys ?? [])])]
    const height = 50 + keys.length * 24
    const box = { x: (i - path.length / 2) * pitch - 115, y: -height / 2, width: 230, height }
    const last = cards.at(-1)
    const from = tables[i - 1]
    const link = before && last && from ? connect(last, box, from, [before], before.out) : null
    cards.push({ id: String(table.index), face: { is: 'step', table, keys }, open: false, head: null, link, ...box })
  })
  return {
    ...centered(tables.length * pitch, Math.max(...cards.map(card => card.height)) + 120),
    cards,
    wires: []
  }
}

type Unit = Item & { tables: readonly Table[] }
type Spot = Unit & { partners: { spot: Spot; step: number }[]; level: number; column: number; row: number }

export const groupUnits = (groups: readonly Group[]): Unit[] =>
  groups.map((group, i) => ({ id: 'group-' + i, face: { is: 'group', group }, tables: group.tables }))

export const tableUnits = (tables: readonly Table[]): Unit[] =>
  tables.map(table => ({ id: String(table.index), face: { is: 'table', table }, tables: [table] }))

const settle = (column: Spot[]) => column.forEach((spot, row) => Object.assign(spot, { row }))

export function mapScene(units: readonly Unit[], canvas: Size): Scene {
  const spots = units.map((unit): Spot => ({ ...unit, partners: [], level: 0, column: 0, row: 0 }))
  const links = mapLinks(units.map(unit => unit.tables)).flatMap(link => {
    const from = spots[link.from]
    const to = spots[link.to]
    return from && to ? [{ ...link, from, to }] : []
  })
  for (const { from, to } of links) {
    from.partners.push({ spot: to, step: 1 })
    to.partners.push({ spot: from, step: -1 })
  }
  const linked = spots.filter(spot => spot.partners.length)
  for (let pass = 0; pass < 60; pass++)
    for (const spot of linked) spot.level = mean(spot.partners.map(p => p.spot.level + p.step))

  const groups = units[0]?.face.is === 'group'
  const letters = Math.max(...units.map(({ tables: [first] }) => first?.label.length ?? 0))
  const card = groups ? { width: 236, height: 60 } : { width: between(180, 62 + letters * 7.2, 280), height: 50 }
  const gap = groups ? { x: 108, y: 44 } : { x: 80, y: 22 }
  const room = canvas.height - footing - 24
  const tight = { x: card.width + gap.x, y: card.height + gap.y }
  const fit = (columns: number) =>
    Math.min(1, canvas.width / (columns * tight.x), room / (Math.ceil(spots.length / columns) * tight.y))
  const widest = spots.map((_, i) => i + 1).reduce((best, count) => (fit(count) >= fit(best) ? count : best), 1)
  const rows = Math.ceil(spots.length / widest)
  const columns = Math.ceil(spots.length / rows)
  const pitch = {
    x: between(tight.x, canvas.width / columns, tight.x + gap.x / 2),
    y: between(tight.y, room / rows, tight.y + gap.y)
  }
  const ordered = [...linked.toSorted((a, b) => a.level - b.level), ...spots.filter(spot => !spot.partners.length)]
  const grid = Array.from({ length: columns }, (_, i) => ordered.slice(i * rows, (i + 1) * rows))
  grid.forEach((column, i) => {
    for (const spot of column) spot.column = i
    settle(column)
  })
  for (let pass = 0; pass < 12; pass++)
    for (const column of pass % 2 ? grid.toReversed() : grid) {
      const pull = ({ partners }: Spot) => (partners.length ? mean(partners.map(p => p.spot.row)) : rows)
      settle(
        column
          .map(spot => ({ spot, pull: pull(spot) }))
          .toSorted((a, b) => a.pull - b.pull)
          .map(({ spot }) => spot)
      )
    }

  const left = (column: number) => (column - columns / 2 + 0.5) * pitch.x - card.width / 2
  const top = (row: number) => (row - rows / 2 + 0.5) * pitch.y - card.height / 2

  const port = ({ column, row }: Spot, height: number, side: 1 | -1): Port => ({
    x: left(column) + (side === 1 ? card.width : 0),
    y: top(row) + card.height * height,
    side
  })

  function wire(from: Spot, to: Spot, height: number) {
    const same = from.column === to.column
    const step = (same ? from.column < columns - 1 || columns === 1 : to.column > from.column) ? 1 : -1
    const start = port(from, height, step)
    const end = port(to, height, same ? step : step === 1 ? -1 : 1)
    if (same) {
      const bend = start.x + step * gap.x * (0.35 + (0.5 * Math.abs(from.row - to.row)) / rows)
      return { start, end, line: `M${start.x} ${start.y}` + curve(start, end, bend) }
    }
    const points: Point[] = [start]
    for (let column = from.column + step; column !== to.column; column += step) {
      const y = start.y + ((end.y - start.y) * (column - from.column)) / (to.column - from.column)
      const lane = top(between(0, Math.round(y / pitch.y + rows / 2), rows)) - (pitch.y - card.height) / 2
      const sides = [left(column), left(column) + card.width].map(x => ({ x, y: lane }))
      points.push(...(step === 1 ? sides : sides.toReversed()))
    }
    points.push(end)
    const parts = points.slice(1).map((point, i) => {
      const last = points[i] ?? start
      return curve(last, point, (last.x + point.x) / 2)
    })
    return { start, end, line: `M${start.x} ${start.y}` + parts.join('') }
  }

  return {
    ...centered(columns * pitch.x, rows * pitch.y + 24),
    cards: grid
      .flatMap(column => column.toSorted((a, b) => a.row - b.row))
      .map(({ id, face, column, row }) => ({
        id,
        face,
        open: false,
        head: null,
        link: null,
        x: left(column),
        y: top(row),
        ...card
      })),
    wires: links.map(({ from, to, count, strong }) => {
      const back = links.find(link => link.from === to && link.to === from)
      const rest = strong && (!back || count > back.count || (count === back.count && from.id < to.id))
      return { from: from.id, to: to.id, count, rest, ...wire(from, to, back ? (from.id < to.id ? 0.32 : 0.68) : 0.5) }
    })
  }
}
