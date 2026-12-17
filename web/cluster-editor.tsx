import { Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ClusterSpec } from '../shared/schema.ts'
import { messageOf } from './api.ts'
import { clusterSpec, groupTables, readClusters, schemaText } from './clusters.ts'
import { search } from './model.ts'
import { useStudio } from './studio.tsx'
import type { Group, Table } from './types.ts'
import { CopyButton, Empty, IconButton, Modal, Notice, SearchBox, TableName } from './ui.tsx'

type ClusterEditorProps = {
  spec: ClusterSpec | null
  save: (spec: ClusterSpec | null) => Promise<void>
  close: () => void
}

export function ClusterEditor({ spec, save, close }: ClusterEditorProps) {
  const { db } = useStudio()
  const tables = [...db.byId.values()].filter(({ view }) => !view)
  const [groups, setGroups] = useState(() =>
    (spec ? groupTables(tables, spec) : db.groups).filter(({ named }) => named)
  )
  const membersFirst = (group?: Group) => [...new Set([...(group?.tables ?? []), ...tables])]
  const [view, setView] = useState(() => ({ index: 0, order: membersFirst(groups[0]) }))
  const [term, setTerm] = useState('')
  const [json, setJSON] = useState<string | null>(null)
  const [error, setError] = useState('')
  const name = useRef<HTMLInputElement>(null)
  const active = groups[view.index]
  const draft = clusterSpec(groups.filter(group => group.tables.length))
  const owners = new Map(
    groupTables(tables, draft).flatMap(group => group.tables.map(table => [table, group] as const))
  )
  const listed = search(view.order, term)
  const text = () => json ?? JSON.stringify(draft, null, 2)

  function show(next: Group[], index: number) {
    setGroups(next)
    setView({ index, order: membersFirst(next[index]) })
    setTerm('')
  }

  function add() {
    flushSync(() => show([...groups, { label: 'New cluster', tables: [], tone: 'plain', named: true }], groups.length))
    name.current?.select()
  }

  function toggle(table: Table) {
    const joins = !active?.tables.includes(table)
    setGroups(
      groups.map(group => {
        const others = group.tables.filter(member => member !== table)
        return { ...group, tables: joins && group === active ? [...others, table] : others }
      })
    )
  }

  function submit(use: (spec: ClusterSpec) => void) {
    setError('')
    try {
      use(readClusters(tables, text()))
    } catch (problem) {
      setError(messageOf(problem))
    }
  }

  function toggleJSON() {
    if (json === null) setJSON(text())
    else
      submit(next => {
        show(
          groupTables(tables, next).filter(({ named }) => named),
          0
        )
        setJSON(null)
      })
  }

  const store = (next: ClusterSpec | null) => save(next).then(close, problem => setError(messageOf(problem)))

  return (
    <Modal title="Clusters" close={close}>
      {json !== null ? (
        <textarea
          className="cluster-json"
          aria-label="Cluster JSON"
          spellCheck={false}
          value={json}
          onChange={e => setJSON(e.target.value)}
        />
      ) : (
        <>
          <div className="line">
            {active && (
              <select
                aria-label="Active cluster"
                value={view.index}
                onChange={e => show(groups, Number(e.target.value))}
              >
                {groups.map((group, i) => (
                  <option key={i} value={i}>
                    {group.label} ({group.tables.length})
                  </option>
                ))}
              </select>
            )}
            <button type="button" onClick={add}>
              <Plus size={15} />
              Add cluster
            </button>
          </div>
          {active ? (
            <>
              <div className="line">
                <input
                  ref={name}
                  aria-label="Cluster name"
                  value={active.label}
                  onChange={e =>
                    setGroups(groups.map(group => (group === active ? { ...group, label: e.target.value } : group)))
                  }
                />
                <IconButton
                  icon={Trash2}
                  label="Remove cluster"
                  onClick={() =>
                    show(
                      groups.filter(group => group !== active),
                      Math.max(0, view.index - 1)
                    )
                  }
                />
              </div>
              <SearchBox label="Search tables and fields" value={term} set={setTerm} />
              <div className="cluster-list">
                {listed.map(table => {
                  const owner = owners.get(table)
                  return (
                    <label key={table.id}>
                      <input type="checkbox" checked={active.tables.includes(table)} onChange={() => toggle(table)} />
                      <TableName table={table} tone={owner?.tone ?? 'plain'} />
                      <small className="clip">{owner?.named && !active.tables.includes(table) && owner.label}</small>
                    </label>
                  )
                })}
                {listed.length === 0 && <Empty>No matching tables</Empty>}
              </div>
            </>
          ) : (
            <Empty>Add a cluster to group related tables.</Empty>
          )}
        </>
      )}
      <Notice>{error}</Notice>
      <div className="line">
        <button type="button" aria-pressed={json !== null} onClick={toggleJSON}>
          JSON
        </button>
        {json !== null && <CopyButton label="Copy schema" value={schemaText(tables)} />}
        {spec && (
          <button type="button" onClick={() => store(null)}>
            Automatic
          </button>
        )}
        <button type="button" className="primary push" onClick={() => submit(store)}>
          Save
        </button>
      </div>
    </Modal>
  )
}
