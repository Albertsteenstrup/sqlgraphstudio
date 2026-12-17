import './base.css'
import './shell.css'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { z } from 'zod'
import { ClusterSpec, TableId, type Catalog } from '../shared/schema.ts'
import { api, ApiError, dropToken, messageOf } from './api.ts'
import { ClusterEditor } from './cluster-editor.tsx'
import { Connection } from './connection.tsx'
import { Editor } from './editor.tsx'
import { Explorer } from './explorer.tsx'
import { Graph } from './graph.tsx'
import { indexCatalog } from './model.ts'
import { formatRoute, parseRoute } from './route.ts'
import { Rows } from './rows.tsx'
import { previewSQL } from './sql.ts'
import { animate, StudioContext, useStored, type Dialog } from './studio.tsx'
import { Empty } from './ui.tsx'

const Draft = z.object({ sql: z.string(), changed: z.boolean(), previous: z.string().nullable() })
const Choices = z.object({ pins: z.array(TableId), rail: z.boolean(), schemas: z.array(z.string()).nullable() })

type WorkspaceProps = { catalog: Catalog; load: (catalog: Catalog) => void }

function Workspace({ catalog, load }: WorkspaceProps) {
  const [choices, choose] = useStored('studio:' + catalog.key, Choices, {
    pins: [],
    rail: innerWidth > 950,
    schemas: null
  })
  const [clusters, setClusters] = useStored('clusters:' + catalog.key, ClusterSpec.nullable(), null)
  const { pins, rail, schemas } = choices
  const db = useMemo(() => indexCatalog(catalog, { clusters, schemas }), [catalog, clusters, schemas])

  const [hash, setHash] = useState(location.hash)
  const route = useMemo(() => parseRoute(hash, db), [hash, db])
  const [last, setLast] = useState<TableId | null>(null)
  const current = 'table' in route ? route.table.id : route.at === 'sql' ? last : null
  if (current !== last) setLast(current)
  const table = (current && db.byId.get(current)) ?? null

  const [draft, setDraft] = useStored('sql:' + catalog.key, Draft.nullable(), null)
  const start = table ?? db.tables[0]
  const sql = draft?.sql ?? (start ? previewSQL(start) : '')
  const previous = draft?.previous ?? null

  const [dialog, open] = useState<Dialog | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const toggleRail = () => choose({ ...choices, rail: !rail })

  useEffect(() => {
    const follow = () => animate(() => setHash(location.hash))
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [])

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'k' || !(e.metaKey || e.ctrlKey) || document.querySelector('dialog[open]')) return
    e.preventDefault()
    if (!rail) flushSync(toggleRail)
    search.current?.focus()
    search.current?.select()
  })
  useEffect(() => {
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  return (
    <StudioContext
      value={{
        db,
        route,
        table,
        go: next => {
          location.hash = formatRoute(next)
        },
        swap: next => {
          history.replaceState(null, '', formatRoute(next))
          setHash(location.hash)
        },
        open,
        toggleRail,
        sql,
        previousSQL: previous === sql ? null : previous,
        write: text => setDraft({ sql: text, changed: true, previous }),
        openSQL: text => {
          setDraft({ sql: text, changed: false, previous: draft?.changed ? sql : previous })
          location.hash = formatRoute({ at: 'sql' })
        }
      }}
    >
      <div className="app">
        {rail && (
          <Explorer
            search={search}
            pins={pins}
            togglePin={id =>
              choose({ ...choices, pins: pins.includes(id) ? pins.filter(pin => pin !== id) : [...pins, id] })
            }
            showSchemas={names => choose({ ...choices, schemas: names })}
          />
        )}
        <section className="work">
          {route.at === 'rows' ? <Rows {...route} /> : route.at === 'sql' ? <Editor /> : <Graph />}
        </section>
      </div>
      {dialog === 'connection' && <Connection load={load} close={() => open(null)} />}
      {dialog === 'clusters' && (
        <ClusterEditor
          spec={clusters ?? catalog.clusters}
          stored={clusters !== null}
          save={setClusters}
          close={() => open(null)}
        />
      )}
    </StudioContext>
  )
}

function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [connecting, connect] = useState(false)
  const expired = error instanceof ApiError && error.code === 'expired'

  function openHome() {
    api('catalog', null).then(setCatalog, problem => {
      if (problem instanceof ApiError && problem.code === 'expired') dropToken()
      setError(problem)
    })
  }
  useEffect(openHome, [])

  function load(next: Catalog) {
    location.hash = formatRoute({ at: 'overview' })
    setCatalog(next)
  }

  if (catalog) return <Workspace key={catalog.key} catalog={catalog} load={load} />
  return (
    <main className="start">
      <Empty>
        {error ? messageOf(error) : 'Opening the database…'}
        {error !== null && (
          <div className="line">
            {expired && (
              <button type="button" className="primary" onClick={() => connect(true)}>
                Connect
              </button>
            )}
            <button
              type="button"
              className={expired ? undefined : 'primary'}
              onClick={() => {
                setError(null)
                openHome()
              }}
            >
              {expired ? 'Start over' : 'Try again'}
            </button>
          </div>
        )}
      </Empty>
      {connecting && <Connection load={load} close={() => connect(false)} />}
    </main>
  )
}

const root = document.getElementById('root')
if (root) createRoot(root).render(<App />)
