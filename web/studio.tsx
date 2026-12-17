import { createContext, useContext, useState } from 'react'
import { flushSync } from 'react-dom'
import { z } from 'zod'
import type { Database, Route, Table } from './types.ts'

export type Dialog = 'connection' | 'clusters'

type Studio = {
  db: Database
  route: Route
  table: Table | null
  go: (route: Route) => void
  swap: (route: Route) => void
  open: (dialog: Dialog) => void
  toggleRail: () => void
  sql: string
  previousSQL: string | null
  write: (sql: string) => void
  openSQL: (sql: string) => void
}

export const StudioContext = createContext<Studio | null>(null)

export function useStudio() {
  const studio = useContext(StudioContext)
  if (!studio) throw new Error('useStudio needs a StudioContext.')
  return studio
}

function read<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return fallback
  }
}

export function useStored<T>(key: string, schema: z.ZodType<T>, fallback: T) {
  const [value, set] = useState(() => read(key, schema, fallback))
  function store(next: T) {
    localStorage.setItem(key, JSON.stringify(next))
    set(next)
  }
  return [value, store] as const
}

export function animate(change: () => void) {
  const show = () => flushSync(change)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) show()
  else document.startViewTransition(show)
}
