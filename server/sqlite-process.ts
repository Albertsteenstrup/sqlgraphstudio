import { fork } from 'node:child_process'
import { once } from 'node:events'
import type { Catalog, Parameter, QueryResult } from '../shared/schema.ts'
import { SourceError, type Source } from './source.ts'

type SqliteFile = { bytes: Uint8Array; name: string }
type Statement = { sql: string; params: Parameter[] }
export type Question = { file: SqliteFile | null } | Statement
export type Answer = { value: Catalog | QueryResult } | { error: string }

const limit = 12_000

const start = () => fork(new URL('sqlite-child.ts', import.meta.url), { serialization: 'advanced' })

export function sqliteSource(file: SqliteFile | null): Source {
  let child = start()

  async function ask(question: Question) {
    child.send(question)
    const [answer]: Answer[] = await once(child, 'message', { signal: AbortSignal.timeout(limit) })
    if (!answer || 'error' in answer) throw new SourceError(answer?.error ?? 'The query gave no answer.')
    return answer.value
  }

  const opened = ask({ file }) as Promise<Catalog>
  let queue: Promise<unknown> = opened.catch(() => {})

  async function run(statement: Statement) {
    try {
      return (await ask(statement)) as QueryResult
    } catch (error) {
      if (child.killed || !(error instanceof Error) || error.name !== 'AbortError') throw error
      child.kill('SIGKILL')
      child = start()
      await ask({ file })
      throw new SourceError('The query took more than 12 seconds and was stopped.')
    }
  }

  return {
    catalog: () => opened,
    query(sql, params) {
      const turn = queue.then(() => run({ sql, params }))
      queue = turn.catch(() => {})
      return turn
    },
    close: () => {
      child.kill('SIGKILL')
    }
  }
}
