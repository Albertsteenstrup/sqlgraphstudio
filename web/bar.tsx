import { ChevronRight, Network, PanelLeft, Rows3, Terminal } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'
import { useStudio } from './studio.tsx'
import type { Route, Table } from './types.ts'
import { IconButton, Tabs } from './ui.tsx'

type Crumb = { label: string; to: Route | null }

function crumbs(route: Route, table: Table | null): Crumb[] {
  if (route.at === 'sql') return [{ label: 'SQL', to: null }]
  const group = route.at === 'group' ? route.group : table?.group
  const trail: Crumb[] = [{ label: 'Overview', to: { at: 'overview' } }]
  if (group) trail.push({ label: group.label, to: { at: 'group', group } })
  if ('table' in route) trail.push({ label: route.table.label, to: { at: 'table', table: route.table } })
  return trail
}

export function Bar({ children }: { children?: ReactNode }) {
  const { db, route, table, go, toggleRail } = useStudio()
  const trail = crumbs(route, table)
  const view = route.at === 'rows' || route.at === 'sql' ? route.at : 'graph'
  const first = table ?? db.tables[0]
  return (
    <header className="bar">
      <IconButton icon={PanelLeft} label="Toggle sidebar" onClick={toggleRail} />
      <nav aria-label="Location">
        {trail.map(({ label, to }, i) => (
          <Fragment key={label + i}>
            {i > 0 && <ChevronRight size={14} />}
            {to && (i < trail.length - 1 || route.at === 'path') ? (
              <button type="button" onClick={() => go(to)}>
                {label}
              </button>
            ) : (
              <strong className="clip">{label}</strong>
            )}
          </Fragment>
        ))}
      </nav>
      <div className="actions">{children}</div>
      <Tabs
        label="View"
        value={view}
        set={next => {
          if (next === view) return
          if (next === 'sql') go({ at: 'sql' })
          else if (next === 'rows' && first) go({ at: 'rows', table: first, filters: [] })
          else go(table ? { at: 'table', table } : { at: 'overview' })
        }}
        items={[
          ['graph', 'Graph', Network],
          ['rows', 'Rows', Rows3],
          ['sql', 'SQL', Terminal]
        ]}
      />
    </header>
  )
}
