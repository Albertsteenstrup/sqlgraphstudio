import { useEffect, useState } from 'react'
import type { QueryInput, QueryResult } from '../shared/schema.ts'
import type { z } from 'zod'
import { api, messageOf } from './api.ts'

type Answer = { request: string } & ({ data: QueryResult } | { error: string })

export function useQuery(input: z.input<typeof QueryInput>, wait = 0) {
  const request = JSON.stringify(input)
  const [answer, setAnswer] = useState<Answer | null>(null)
  useEffect(() => {
    let late = false
    const timer = setTimeout(async () => {
      const next = await api('query', JSON.parse(request)).then(
        data => ({ request, data }),
        (error: unknown) => ({ request, error: messageOf(error) })
      )
      if (!late) setAnswer(next)
    }, wait)
    return () => {
      late = true
      clearTimeout(timer)
    }
  }, [request, wait])

  const loading = answer?.request !== request
  return {
    request,
    loading,
    error: !loading && 'error' in answer ? answer.error : null,
    data: answer && 'data' in answer ? answer.data : null,
    change: (edit: (rows: unknown[][]) => unknown[][]) =>
      setAnswer(now => (now && 'data' in now ? { ...now, data: { ...now.data, rows: edit(now.data.rows) } } : now))
  }
}
