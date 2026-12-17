export type Cell = readonly [row: number, column: number]
export type Range = { anchor: Cell; head: Cell }
export type Selection = { active: Range; others: Range[] }

export const only = (active: Range): Selection => ({ active, others: [] })
export const at = (cell: Cell): Range => ({ anchor: cell, head: cell })

export const box = ({ anchor, head }: Range) => ({
  top: Math.min(anchor[0], head[0]),
  bottom: Math.max(anchor[0], head[0]),
  left: Math.min(anchor[1], head[1]),
  right: Math.max(anchor[1], head[1])
})

export const covers = ({ active, others }: Selection, [row, column]: Cell) =>
  [active, ...others].some(range => {
    const { top, bottom, left, right } = box(range)
    return row >= top && row <= bottom && column >= left && column <= right
  })

export function extend({ active, others }: Selection, { anchor, head }: Range): Selection {
  const start: Cell = [
    anchor[0] === head[0] ? active.anchor[0] : anchor[0],
    anchor[1] === head[1] ? active.anchor[1] : anchor[1]
  ]
  return { active: { anchor: start, head }, others }
}

export function toggle({ active, others }: Selection, range: Range): Selection {
  const all = [...others, active]
  const rest = all.filter(each => String([each.anchor, each.head]) !== String([range.anchor, range.head]))
  const last = rest.at(-1)
  return last && rest.length < all.length ? { active: last, others: rest.slice(0, -1) } : { active: range, others: all }
}

export function toText(rows: string[][]) {
  const lines = rows.map(row =>
    row.map(text => (/[\t\r\n]|^"/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)).join('\t')
  )
  return lines.join('\n') + (lines.length > 1 && !lines.at(-1) ? '\n' : '')
}

export function fromText(text: string) {
  const rows: string[][] = [[]]
  const cell = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r?\n|\r|$)/g
  for (const [, quoted, plain = '', end] of text.replace(/\r?\n$/, '').matchAll(cell)) {
    rows.at(-1)?.push(quoted?.replaceAll('""', '"') ?? plain)
    if (!end) break
    if (end !== '\t') rows.push([])
  }
  return rows
}
