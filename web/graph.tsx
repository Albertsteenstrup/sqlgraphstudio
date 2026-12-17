import { ChevronLeft, ChevronRight, Layers, Merge, Minus, Plus, Route as PathIcon, Terminal } from 'lucide-react'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ToggleEvent
} from 'react'
import { Bar } from './bar.tsx'
import { CardView, type Heat } from './card.tsx'
import { between, percent } from './format.ts'
import {
  footing,
  groupUnits,
  mapScene,
  pathScene,
  tableScene,
  tableUnits,
  type Card,
  type Point,
  type Scene,
  type Size
} from './layout.ts'
import { paths, search } from './model.ts'
import { formatRoute } from './route.ts'
import { joinSQL } from './sql.ts'
import { animate, useStudio } from './studio.tsx'
import type { Database, Edge, Route, Table } from './types.ts'
import { Empty, IconButton, Modal, SearchBox, TableName } from './ui.tsx'
import './graph.css'

function Finder({ start, close }: { start: Table; close: () => void }) {
  const { db, go } = useStudio()
  const [term, setTerm] = useState('')
  const [index, setIndex] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const found = search(db.tables, term).filter(table => table !== start && !table.view)
  useEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])

  function choose(to: Table) {
    close()
    go({ at: 'path', table: start, to, choice: 0 })
  }
  function onKeyDown(e: KeyboardEvent) {
    const chosen = found[index]
    if (e.key === 'Enter' && chosen) choose(chosen)
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    setIndex(between(0, index + (e.key === 'ArrowDown' ? 1 : -1), found.length - 1))
  }
  return (
    <Modal title={'Path from ' + start.label} close={close}>
      <SearchBox
        label="Search tables and fields"
        value={term}
        set={next => {
          setTerm(next)
          setIndex(0)
        }}
        onKeyDown={onKeyDown}
      />
      <div className="found" ref={list}>
        {found.map((table, i) => (
          <button type="button" key={table.id} aria-current={i === index} onClick={() => choose(table)}>
            <TableName table={table} />
          </button>
        ))}
        {!found.length && <Empty>No matches</Empty>}
      </div>
    </Modal>
  )
}

function Actions({ routes }: { routes: Edge[][] }) {
  const { route, go, open, openSQL } = useStudio()
  const [finding, setFinding] = useState(false)
  if (route.at === 'table')
    return (
      <>
        <button type="button" title="Find path" onClick={() => setFinding(true)}>
          <PathIcon size={15} />
          <span className="word">Find path</span>
        </button>
        {finding && <Finder start={route.table} close={() => setFinding(false)} />}
      </>
    )
  if (route.at !== 'path')
    return (
      <button type="button" title="Clusters" onClick={() => open('clusters')}>
        <Layers size={15} />
        <span className="word">Clusters</span>
      </button>
    )
  const choice = pick(route.choice, routes)
  const edges = routes[choice]
  return (
    edges && (
      <>
        <IconButton
          icon={ChevronLeft}
          label="Previous path"
          disabled={!choice}
          onClick={() => go({ ...route, choice: choice - 1 })}
        />
        <small className="place">
          {choice + 1} of {routes.length}
        </small>
        <IconButton
          icon={ChevronRight}
          label="Next path"
          disabled={choice === routes.length - 1}
          onClick={() => go({ ...route, choice: choice + 1 })}
        />
        <button type="button" title="Open in SQL" onClick={() => openSQL(joinSQL(route.table, edges))}>
          <Merge size={15} />
          <span className="word">Open in SQL</span>
        </button>
      </>
    )
  )
}

const pick = (choice: number, routes: Edge[][]) => (choice in routes ? choice : 0)

function draw(db: Database, route: Route, routes: Edge[][], opened: readonly string[], canvas: Size): Scene | null {
  if (route.at === 'table') return tableScene(route.table, opened, canvas.width)
  if (route.at === 'path') {
    const path = routes[pick(route.choice, routes)]
    return path ? pathScene(route.table, path) : null
  }
  const units =
    route.at === 'group'
      ? tableUnits(route.group.tables)
      : db.groups.length
        ? groupUnits(db.groups)
        : tableUnits(db.tables.filter(table => !table.view))
  return units.length ? mapScene(units, canvas) : null
}

function Joint({ id, link, flat }: { id: string; link: NonNullable<Card['link']>; flat: boolean }) {
  const { openSQL } = useStudio()
  const { start, edges, out, at, angle } = link
  const button = useRef<HTMLButtonElement>(null)
  const [first] = edges
  if (!first) return null
  const ends = [start.label, first.other.label]
  const name = (out ? ends : ends.toReversed()).join(' → ')

  function place(e: ToggleEvent<HTMLDivElement>) {
    const box = button.current?.getBoundingClientRect()
    if (!box || e.newState === 'closed') return
    const below = box.y < innerHeight / 2
    Object.assign(e.currentTarget.style, {
      left: between(142, box.x + box.width / 2, innerWidth - 142) + 'px',
      top: below ? box.bottom + 6 + 'px' : 'auto',
      bottom: below ? 'auto' : innerHeight - box.y + 6 + 'px'
    })
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className={'joint ' + (out ? 'out' : 'in')}
        aria-label={'Link ' + name}
        popoverTarget={id}
        style={flat ? {} : { left: at.x, top: at.y, rotate: angle + 'deg' }}
      >
        <svg width="10" height="10" viewBox="-5 -5 10 10" aria-hidden="true">
          <path d="M-4 -3.5L4 0L-4 3.5z" />
        </svg>
      </button>
      <div id={id} popover="auto" className="link-card" onBeforeToggle={place}>
        <strong>{name}</strong>
        {edges.map(edge => (
          <section key={edge.id}>
            {edge.keys.map((key, i) => (
              <code key={key}>{out ? `${key} → ${edge.target[i]}` : `${edge.target[i]} → ${key}`}</code>
            ))}
            {edge.filled !== null && <small>{percent(edge.filled)} filled</small>}
            <button type="button" onClick={() => openSQL(joinSQL(start, [edge]))}>
              <Terminal size={14} />
              Join in SQL
            </button>
          </section>
        ))}
      </div>
    </>
  )
}

type View = Point & { scale: number }
type Hot = { id: string; heat: NonNullable<Heat> }
type Local = { place: string; opened: string[]; hot: Hot | null; view: View | null; glide: boolean }

const bound = (scale: number) => between(0.1, scale, 1.25)

function fitted(scene: Scene, canvas: Size): View {
  const floor = canvas.height - footing
  const scale = bound(Math.min(canvas.width / scene.width, floor / scene.height))
  const height = scene.height * scale
  return {
    scale,
    x: canvas.width / 2 - (scene.x + scene.width / 2) * scale,
    y: Math.min((canvas.height - height) / 2, floor - height) - scene.y * scale
  }
}

function zoomed(view: View, factor: number, { x, y }: Point): View {
  const scale = bound(view.scale * factor)
  const ratio = scale / view.scale
  return { scale, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio }
}

function lighten({ cards, wires }: Scene, { id, heat }: Hot) {
  if (heat === 'card') return wires.filter(w => w.from === id || w.to === id).flatMap(w => [w.from, w.to])
  const holds = ({ face }: Card) =>
    face.is === 'more' ? face.rest.some(n => heat.includes(n.table)) : 'table' in face && heat.includes(face.table)
  return [id, ...cards.filter(holds).map(card => card.id)]
}

export function Graph() {
  const { db, route } = useStudio()
  const canvas = useRef<HTMLDivElement>(null)
  const grip = useRef<Point | null>(null)
  const [size, setSize] = useState<Size | null>(null)
  const place = formatRoute(route)
  const fresh = useMemo(
    (): Local => ({
      place,
      opened: route.at === 'table' ? [String(route.table.index)] : [],
      hot: null,
      view: null,
      glide: false
    }),
    [place, route]
  )
  const [stored, setLocal] = useState(fresh)
  const { opened, hot, view, glide } = stored.place === place ? stored : fresh
  const edit = (change: (old: Local) => Partial<Local>) =>
    setLocal(last => {
      const old = last.place === place ? last : fresh
      return { ...old, ...change(old) }
    })

  const routes = useMemo(() => (route.at === 'path' ? paths(route.table, route.to) : []), [route])
  const scene = useMemo(() => size && draw(db, route, routes, opened, size), [db, route, routes, opened, size])
  const flat = size !== null && size.width < 600
  const fit = scene && size ? fitted(scene, size) : { x: 0, y: 0, scale: 1 }
  const { x, y, scale } = view ?? fit
  const lit = new Set(scene && hot ? lighten(scene, hot) : [])
  const toneOf = ({ from, to }: { from: string; to: string }) => {
    if (!lit.has(from) || !lit.has(to)) return ''
    return from === hot?.id ? 'out' : to === hot?.id ? 'in' : ''
  }
  const center = scene?.cards[0]?.id ?? ''
  const joined = (id: string) =>
    hot?.id === id ? hot.heat === 'card' || lit.has(center) : hot?.id === center && lit.has(id)

  useLayoutEffect(() => {
    const node = canvas.current
    if (!node) return
    const measure = () => setSize({ width: node.clientWidth, height: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (place) canvas.current?.scrollTo(0, 0)
  }, [place])

  const zoom = (factor: number, at: Point, smooth: boolean) =>
    edit(old => ({ view: zoomed(old.view ?? fit, factor, at), glide: smooth }))
  const pan = (dx: number, dy: number) =>
    edit(old => {
      const from = old.view ?? fit
      return { view: { ...from, x: from.x + dx, y: from.y + dy }, glide: false }
    })

  const onWheel = useEffectEvent((e: WheelEvent) => {
    const node = canvas.current
    if (!node || flat || !(e.target instanceof Element)) return
    const pinch = e.ctrlKey || e.metaKey
    const list = e.target.closest('.list')
    if (!pinch && list && list.scrollHeight > list.clientHeight) return
    e.preventDefault()
    node.querySelector<HTMLElement>('.link-card:popover-open')?.hidePopover()
    const box = node.getBoundingClientRect()
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    if (pinch) zoom(Math.exp(-e.deltaY * unit * 0.008), { x: e.clientX - box.x, y: e.clientY - box.y }, false)
    else pan(-e.deltaX * unit, -e.deltaY * unit)
  })
  useEffect(() => {
    const node = canvas.current
    node?.addEventListener('wheel', onWheel, { passive: false })
    return () => node?.removeEventListener('wheel', onWheel)
  }, [])

  function grab(e: PointerEvent<HTMLDivElement>) {
    if (flat || e.button !== 0 || (e.target instanceof Element && e.target.closest('.card, button, .hit, .link-card')))
      return
    e.currentTarget.setPointerCapture(e.pointerId)
    grip.current = { x: e.clientX, y: e.clientY }
  }
  function drag(e: PointerEvent) {
    if (!grip.current) return
    pan(e.clientX - grip.current.x, e.clientY - grip.current.y)
    grip.current = { x: e.clientX, y: e.clientY }
  }
  const toggle = (id: string) =>
    animate(() =>
      edit(old => ({
        opened: old.opened.includes(id) ? old.opened.filter(other => other !== id) : [...old.opened, id]
      }))
    )
  const middle = { x: (size?.width ?? 0) / 2, y: (size?.height ?? 0) / 2 }

  return (
    <>
      <Bar>
        <Actions routes={routes} />
      </Bar>
      <div
        ref={canvas}
        className={'canvas' + (flat ? ' stack' : '') + (lit.size ? ' lit' : '')}
        onPointerDown={grab}
        onPointerMove={drag}
        onLostPointerCapture={() => {
          grip.current = null
        }}
      >
        {size && !scene && (
          <Empty>
            {route.at === 'path' ? `No path links ${route.table.label} and ${route.to.label}.` : 'No tables'}
          </Empty>
        )}
        {scene && (
          <div
            className={'plane' + (glide ? ' glide' : '')}
            style={flat ? {} : { transform: `translate(${x}px, ${y}px) scale(${scale})` }}
          >
            {!flat && (
              <svg className="wires" aria-hidden="true">
                {scene.wires.map(wire => {
                  const tone = toneOf(wire)
                  return (
                    (wire.rest || tone) && (
                      <path key={wire.from + '>' + wire.to} d={wire.line} className={'bond ' + tone} />
                    )
                  )
                })}
                {scene.cards.map(
                  ({ id, link }) =>
                    link && (
                      <g key={id} className={(link.out ? 'out' : 'in') + (joined(id) ? ' hot' : '')}>
                        <path d={link.line} />
                        {link.edges.length > 0 && (
                          <path
                            d={link.line}
                            className="hit"
                            onClick={() => document.getElementById('link-' + id)?.showPopover()}
                          />
                        )}
                      </g>
                    )
                )}
              </svg>
            )}
            {scene.cards.map(card => (
              <div key={card.id} className={'spot ' + card.face.is + (lit.has(card.id) ? ' near' : '')}>
                {card.head && (
                  <h3 className={card.head.tone} style={{ left: card.x, top: card.y - 32 }}>
                    {card.head.label}{' '}
                    <small>
                      {card.head.shown !== card.head.count && `${card.head.shown} of `}
                      {card.head.count}
                    </small>
                  </h3>
                )}
                {card.link && <Joint id={'link-' + card.id} link={card.link} flat={flat} />}
                <article
                  className={'card' + (card.open ? ' open' : '')}
                  style={{
                    viewTransitionName: 'card-' + card.id,
                    ...(flat
                      ? card.open && { height: card.height }
                      : { left: card.x, top: card.y, width: card.width, height: card.height })
                  }}
                >
                  <CardView
                    card={card}
                    toggle={() => toggle(card.id)}
                    heat={heat => edit(() => ({ hot: heat && { id: card.id, heat } }))}
                  />
                </article>
              </div>
            ))}
            {!flat &&
              scene.wires
                .filter(wire => wire.count > 1 && toneOf(wire))
                .map(wire => {
                  const held = wire.from === hot?.id
                  const end = held ? wire.end : wire.start
                  return (
                    <span
                      key={wire.from + '>' + wire.to}
                      className={'count ' + (held ? 'out' : 'in')}
                      style={{ left: end.x + end.side * 17, top: end.y }}
                    >
                      {wire.count}
                    </span>
                  )
                })}
            {route.at === 'table' && scene.cards.length === 1 && (
              <p className="alone" style={{ top: (scene.cards[0]?.height ?? 0) / 2 + 18 }}>
                No linked tables
              </p>
            )}
          </div>
        )}
        {scene && !flat && (
          <div className="zoom">
            <IconButton icon={Minus} label="Zoom out" onClick={() => zoom(1 / 1.2, middle, true)} />
            <button type="button" title="Fit to the window" onClick={() => edit(() => ({ view: null, glide: true }))}>
              {Math.round(scale * 100)}%
            </button>
            <IconButton icon={Plus} label="Zoom in" onClick={() => zoom(1.2, middle, true)} />
          </div>
        )}
      </div>
    </>
  )
}
