import type { ReactNode, RefObject } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react'
import './data.css'

export type Sort = { column: string; desc: boolean }

type Cells = { columns: string[]; rows: unknown[][] }

type GridProps = Cells & {
  empty: ReactNode
  ref?: RefObject<HTMLDivElement | null>
  types?: Map<string, string>
  offset?: number
  sorting?: { sort: Sort | null; set: (sort: Sort) => void }
  selection?: { index: number | null; pick: (index: number) => void }
  href?: (column: string, value: unknown) => string | undefined
}

const digits = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i
const numericType = /^((tiny|small|medium|big)?int(?!erval)|num|dec|real|double|float|money)/i

export const textOf = (value: unknown) =>
  value === null ? 'NULL' : typeof value === 'object' ? JSON.stringify(value) : String(value)

export function Value({ value }: { value: unknown }) {
  if (value === null) return <i className="blank">NULL</i>
  return textOf(value) || <i className="blank">empty</i>
}

function reveal(button: HTMLButtonElement | null) {
  button?.focus({ preventScroll: true })
  button?.scrollIntoView({ block: 'nearest' })
}

export function Grid({ columns, rows, types, offset = 0, sorting, selection, href, empty, ref }: GridProps) {
  const numeric = columns.map((name, i) => {
    const type = types?.get(name)
    if (type) return numericType.test(type)
    const values = rows.map(row => row[i]).filter(value => value !== null)
    return values.length > 0 && values.every(value => digits.test(textOf(value)))
  })
  return (
    <div className="grid" ref={ref}>
      <table>
        <thead>
          <tr>
            <th>#</th>
            {columns.map((name, i) => {
              const active = sorting?.sort?.column === name ? sorting.sort : null
              const Icon = active ? (active.desc ? ArrowDown : ArrowUp) : ArrowUpDown
              return (
                <th
                  key={i}
                  title={types?.get(name)}
                  className={numeric[i] ? 'numeric' : undefined}
                  aria-sort={active ? (active.desc ? 'descending' : 'ascending') : undefined}
                >
                  {sorting ? (
                    <button type="button" onClick={() => sorting.set({ column: name, desc: active?.desc === false })}>
                      {name}
                      <Icon size={12} />
                    </button>
                  ) : (
                    name
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} aria-selected={selection?.index === i} onClick={() => selection?.pick(i)}>
              <td>
                {selection ? (
                  <button
                    type="button"
                    ref={selection.index === i ? reveal : null}
                    aria-label={'Open row ' + (offset + i + 1)}
                  >
                    {offset + i + 1}
                  </button>
                ) : (
                  offset + i + 1
                )}
              </td>
              {row.map((value, j) => {
                const link = href?.(columns[j] ?? '', value)
                const cell = <Value value={typeof value === 'string' ? value.slice(0, 300) : value} />
                return (
                  <td key={j} className={numeric[j] ? 'numeric' : undefined} title={textOf(value)}>
                    {link ? <a href={link}>{cell}</a> : cell}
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
