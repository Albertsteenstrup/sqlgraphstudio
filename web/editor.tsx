import { useState, type KeyboardEvent } from 'react'
import { Play, Undo2 } from 'lucide-react'
import type { QueryResult } from '../shared/schema.ts'
import { api, messageOf } from './api.ts'
import { Bar } from './bar.tsx'
import { number, plural } from './format.ts'
import { Csv, Grid } from './grid.tsx'
import { useStudio } from './studio.tsx'
import { CopyButton, Empty, Notice } from './ui.tsx'

type Outcome = { sql: string } & ({ data: QueryResult; ms: number } | { error: string })

function Results({ outcome }: { outcome: Outcome | null }) {
  if (!outcome) return <Empty>Read-only. Shows up to 200 rows.</Empty>
  if ('error' in outcome) return <Notice>{outcome.error}</Notice>
  const { data, ms } = outcome
  return (
    <>
      <div className="line">
        <strong>{data.more ? `First ${data.rows.length} rows` : plural(data.rows.length, 'row')}</strong>
        <small>{number(ms)} ms</small>
        <span className="push" />
        <Csv data={data} name="results" />
      </div>
      <Grid place={data} columns={data.columns} rows={data.rows} empty={<Empty>The query returned no rows.</Empty>} />
    </>
  )
}

export function Editor() {
  const { sql, previousSQL, write, openSQL } = useStudio()
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [running, setRunning] = useState(false)

  async function run() {
    if (running || !sql.trim()) return
    setRunning(true)
    const start = performance.now()
    setOutcome(
      await api('query', { sql }).then(
        data => ({ sql, data, ms: Math.round(performance.now() - start) }),
        (error: unknown) => ({ sql, error: messageOf(error) })
      )
    )
    setRunning(false)
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    void run()
  }

  return (
    <>
      <Bar>
        {previousSQL !== null && (
          <button type="button" aria-label="Restore previous query" onClick={() => openSQL(previousSQL)}>
            <Undo2 size={14} />
            <span className="restore">Restore previous query</span>
          </button>
        )}
        <CopyButton value={sql} label="Copy" />
        <button type="button" className="primary" disabled={running || !sql.trim()} onClick={run}>
          <Play size={14} fill="currentColor" />
          {running ? 'Running…' : 'Run'}
          <kbd>⌘↵</kbd>
        </button>
      </Bar>
      <textarea
        className="sql"
        aria-label="SQL query"
        spellCheck={false}
        value={sql}
        onChange={e => write(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="results" aria-busy={running || (outcome !== null && outcome.sql !== sql)}>
        <Results outcome={outcome} />
      </div>
    </>
  )
}
