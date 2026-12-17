import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode
} from 'react'
import { flushSync } from 'react-dom'
import { Download } from 'lucide-react'
import './data.css'
import type { Change } from './edits.ts'
import { between, textOf } from './format.ts'
import { at, box, covers, extend, fromText, only, toggle, toText, type Cell, type Selection } from './selection.ts'
import type { Sort } from './types.ts'

type Cells = { columns: string[]; rows: unknown[][] }

type Sheet = {
  editable: (column: string) => boolean
  write: (changes: Change[]) => void
  replay: (way: 'undo' | 'redo') => void
}

type GridProps = Cells & {
  place: unknown
  empty: ReactNode
  types?: Map<string, string>
  offset?: number
  sort?: Sort | undefined
  renderMenu?: (column: string) => ReactNode
  renderLinks?: (row: unknown[], column: string) => ReactNode
  sheet?: Sheet | undefined
}

const digits = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const numericType = /^((tiny|small|medium|big)?int(?!erval)|num|dec|real|double|float|money)/i
const far = 1e6
const moves: Record<string, Cell> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
  PageUp: [-15, 0],
  PageDown: [15, 0],
  Home: [0, -far],
  End: [0, far]
}

function Value({ value }: { value: unknown }) {
  if (value === null) return <i className="blank">NULL</i>
  return textOf(value).slice(0, 300) || <i className="blank">empty</i>
}

function aimed(target: EventTarget): Cell | null {
  if (!(target instanceof Element) || target.closest('a, button, textarea, [popover]')) return null
  const cell = target.closest<HTMLTableCellElement>('td, th')
  const row = cell?.closest('tr')
  return cell && row ? [row.rowIndex - 1, cell.cellIndex - 1] : null
}

type CellEditorProps = {
  start: string
  text: string
  readOnly: boolean
  commit: (text: string) => void
  leave: (move: Cell) => void
}

function CellEditor({ start, text, readOnly, commit, leave }: CellEditorProps) {
  const node = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    node.current?.focus()
    node.current?.setSelectionRange(far, far)
  }, [])

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    const field = e.currentTarget
    if (e.nativeEvent.isComposing || !['Enter', 'Tab', 'Escape'].includes(e.key)) return
    e.preventDefault()
    if (e.key === 'Enter' && (e.altKey || e.metaKey || e.ctrlKey)) {
      if (!readOnly) field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end')
      return
    }
    if (e.key === 'Escape') field.value = text
    const step = e.key === 'Escape' ? 0 : e.shiftKey ? -1 : 1
    leave(e.key === 'Tab' ? [0, step] : [step, 0])
  }
  return (
    <textarea
      ref={node}
      aria-label="Cell"
      spellCheck={false}
      defaultValue={start}
      readOnly={readOnly}
      onKeyDown={onKeyDown}
      onBlur={e => document.activeElement !== e.target && commit(e.target.value)}
    />
  )
}

export function Grid({
  place,
  columns,
  rows,
  types,
  offset = 0,
  sort,
  renderMenu,
  renderLinks,
  sheet,
  empty
}: GridProps) {
  const id = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const table = useRef<HTMLTableElement>(null)
  const dragged = useRef<Cell | null>(null)
  const fresh = { place, selection: only(at([0, 0])), draft: null }
  const [stored, hold] = useState<{ place: unknown; selection: Selection; draft: string | null }>(fresh)
  const { selection, draft } = stored.place === place ? stored : fresh
  const { active } = selection
  const [row, column] = active.anchor
  const last: Cell = [rows.length - 1, columns.length - 1]

  const numeric = columns.map((name, i) => {
    const type = types?.get(name)
    if (type) return numericType.test(type)
    const values = rows.map(each => each[i]).filter(value => value !== null)
    return values.length > 0 && values.every(value => digits.test(textOf(value)))
  })
  const text = ([r, c]: Cell) => textOf(rows[r]?.[c] ?? null)
  const editable = (c: number) => sheet?.editable(columns[c] ?? '') ?? false
  const cells = () =>
    rows.flatMap((_, r) => columns.map((_name, c): Cell => [r, c]).filter(cell => covers(selection, cell)))
  const write = (targets: Cell[], value: (cell: Cell) => string) =>
    sheet?.write(targets.map(cell => ({ row: cell[0], column: cell[1], value: value(cell) })))
  const clear = () => write(cells(), () => '')

  const shown = useRef(place)
  useEffect(() => {
    if (shown.current !== place) scroller.current?.scrollTo({ top: 0 })
    shown.current = place
  }, [place])

  const select = (next: Selection) => hold({ place, selection: next, draft: null })
  const edit = (start: string) => flushSync(() => hold({ place, selection: only(at([row, column])), draft: start }))
  const inside = ([r, c]: Cell): Cell => [between(0, r, last[0]), between(0, c, last[1])]
  const element = ([r, c]: Cell) => table.current?.rows[r + 1]?.cells[c + 1]

  function show(next: Selection) {
    flushSync(() => select(next))
    element(next.active.head)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const shift = (from: Cell, [down, right]: Cell) => inside([from[0] + down, from[1] + right])

  function commit(value: string) {
    select(selection)
    if (value !== text(active.anchor)) write([active.anchor], () => value)
  }
  function leave(move: Cell) {
    table.current?.focus()
    show(only(at(shift(active.anchor, move))))
  }

  const lines = ([r, c]: Cell) => ({ anchor: inside([r, c]), head: inside([r < 0 ? far : r, c < 0 ? far : c]) })

  function onMouseDown(e: MouseEvent) {
    const cell = aimed(e.target)
    dragged.current = e.button === 0 ? cell : null
    if (!cell || e.button !== 0) return
    table.current?.focus({ preventScroll: true })
    const range = lines(cell)
    if (e.shiftKey) select(extend(selection, range))
    else if (e.metaKey || e.ctrlKey) select(toggle(selection, range))
    else select(only(range))
  }
  function onPointerOver(e: PointerEvent) {
    const start = dragged.current
    const cell = aimed(e.target)
    if (!start || !cell || e.buttons !== 1 || e.pointerType !== 'mouse') return
    const [r, c] = inside(cell)
    select(extend(selection, lines([start[0] < 0 ? -1 : r, start[1] < 0 ? -1 : c])))
  }

  function onCommand(key: string, again: boolean) {
    const { top, bottom } = box(active)
    const source = bottom > top ? top : top - 1
    if (key === 'a') select(only(lines([-1, -1])))
    else if (!sheet) return false
    else if (key === 'z' || key === 'y') sheet.replay(again || key === 'y' ? 'redo' : 'undo')
    else if (key === 'd' && source >= 0)
      write(
        cells().filter(cell => cell[0] > source),
        cell => text([source, cell[1]])
      )
    else return false
    return true
  }

  function onKey(e: KeyboardEvent) {
    const command = e.metaKey || e.ctrlKey
    const move = moves[e.key]
    if (e.altKey && e.key === 'ArrowDown') element([-1, column])?.querySelector('button')?.click()
    else if (e.altKey && e.key === 'Enter') element(active.anchor)?.querySelector<HTMLElement>('.follow')?.click()
    else if (e.altKey && move) return false
    else if (move) {
      const step: Cell = command ? [move[0] * far, move[1] * far] : move
      show(
        e.shiftKey
          ? { ...selection, active: { ...active, head: shift(active.head, step) } }
          : only(at(shift(active.anchor, step)))
      )
    } else if (e.key === 'Tab') {
      const next = column + (e.shiftKey ? -1 : 1)
      if (next < 0 || next > last[1]) return false
      show(only(at([row, next])))
    } else if (e.key === ' ' && (e.shiftKey || command)) {
      const { top, bottom, left, right } = box(active)
      select(
        only(e.shiftKey ? { anchor: [top, 0], head: [bottom, last[1]] } : { anchor: [0, left], head: [last[0], right] })
      )
    } else if (e.key === 'Enter' || e.key === 'F2') edit(text(active.anchor))
    else if (e.key === 'Escape') {
      select(only(at(active.anchor)))
      return false
    } else if (e.key === 'Backspace' || e.key === 'Delete') clear()
    else if (command) return onCommand(e.key.toLowerCase(), e.shiftKey)
    else {
      if (editable(column) && (e.key.length === 1 || e.key === 'Dead' || e.key === 'Process')) edit('')
      return false
    }
    return true
  }

  function paste(block: string[][]) {
    const { top, bottom, left, right } = box(active)
    const width = block[0]?.length ?? 0
    if (block.length === 1 && width === 1) return write(cells(), () => block[0]?.[0] ?? '')
    const [tall, wide] = [bottom - top + 1, right - left + 1]
    const size = [tall % block.length ? block.length : tall, wide % width ? width : wide] as const
    const targets = Array.from({ length: size[0] }, (_, r) =>
      Array.from({ length: size[1] }, (_each, c): Cell => [top + r, left + c])
    )
    write(targets.flat(), ([r, c]) => block[(r - top) % block.length]?.[(c - left) % width] ?? '')
  }

  const onClipboard = useEffectEvent((e: ClipboardEvent) => {
    if (document.activeElement !== table.current || !e.clipboardData || !rows.length) return
    e.preventDefault()
    if (e.type === 'paste') return paste(fromText(e.clipboardData.getData('text/plain')))
    const picked = cells()
    const across = [...new Set(picked.map(cell => cell[1]))].toSorted((a, b) => a - b)
    const down = [...new Set(picked.map(cell => cell[0]))]
    e.clipboardData.setData(
      'text/plain',
      toText(down.map(r => across.map(c => (covers(selection, [r, c]) ? text([r, c]) : ''))))
    )
    if (e.type === 'cut') clear()
  })
  useEffect(() => {
    const events = ['copy', 'cut', 'paste'] as const
    for (const event of events) document.addEventListener(event, onClipboard)
    return () => {
      for (const event of events) document.removeEventListener(event, onClipboard)
    }
  }, [])

  return (
    <div className="grid" ref={scroller}>
      <table
        ref={table}
        role="grid"
        tabIndex={0}
        aria-label="Rows"
        aria-multiselectable
        aria-activedescendant={rows.length ? id : undefined}
        onMouseDown={onMouseDown}
        onPointerOver={onPointerOver}
        onDoubleClick={e => {
          const cell = aimed(e.target)
          if (cell && cell[0] >= 0 && cell[1] >= 0) edit(text(cell))
        }}
        onKeyDown={e => {
          if (e.target === e.currentTarget && rows.length && onKey(e)) e.preventDefault()
        }}
      >
        <thead>
          <tr>
            <th aria-label="Row" />
            {columns.map((name, i) => {
              const sorted = sort?.column === name
              return (
                <th
                  key={i}
                  title={types?.get(name)}
                  className={numeric[i] ? 'numeric' : undefined}
                  aria-sort={sorted ? (sort.desc ? 'descending' : 'ascending') : undefined}
                >
                  <span>
                    <span className="clip">{name}</span>
                    {renderMenu?.(name)}
                  </span>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((values, r) => (
            <tr key={r}>
              <th scope="row">{offset + r + 1}</th>
              {values.map((value, c) => {
                const current = r === row && c === column
                return (
                  <td
                    key={c}
                    id={current ? id : undefined}
                    className={numeric[c] ? 'numeric' : undefined}
                    title={textOf(value)}
                    aria-selected={covers(selection, [r, c])}
                  >
                    <Value value={value} />
                    {renderLinks?.(values, columns[c] ?? '')}
                    {current && draft !== null && (
                      <CellEditor
                        start={draft}
                        text={text([r, c])}
                        readOnly={!editable(c)}
                        commit={commit}
                        leave={leave}
                      />
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && empty}
    </div>
  )
}

const csvCell = (value: unknown) => {
  if (value === null) return ''
  const text = textOf(value)
  const formula = /^[=+@\t\r-]/.test(text) && !digits.test(text)
  return '"' + (formula ? "'" : '') + text.replaceAll('"', '""') + '"'
}

export function Csv({ data, name }: { data: Cells | null; name: string }) {
  function download() {
    if (!data) return
    const csv = [data.columns, ...data.rows].map(row => row.map(csvCell).join(',')).join('\r\n')
    const anchor = document.createElement('a')
    anchor.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    anchor.download = name + '.csv'
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(anchor.href), 500)
  }
  return (
    <button type="button" disabled={!data?.rows.length} title="Download these rows" onClick={download}>
      <Download size={14} />
      CSV
    </button>
  )
}
