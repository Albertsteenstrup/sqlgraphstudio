import type { z } from 'zod'
import type {
  Catalog,
  ClusterSpec,
  DatabaseName,
  EditInput,
  Failure,
  PostgresInput,
  QueryInput,
  QueryResult,
  Session
} from '../shared/schema.ts'

type Actions = {
  catalog: { input: null; output: Catalog }
  databases: { input: null; output: string[] }
  open: { input: z.input<typeof DatabaseName>; output: Catalog }
  clusters: { input: ClusterSpec | null; output: Catalog }
  edit: { input: EditInput; output: unknown[][] }
  query: { input: z.input<typeof QueryInput>; output: QueryResult }
  postgres: { input: z.input<typeof PostgresInput>; output: Session }
  sqlite: { input: File; output: Session }
}

const tokenKey = 'studio:token'
export const keepToken = (token: string) => sessionStorage.setItem(tokenKey, token)
export const readToken = () => sessionStorage.getItem(tokenKey) ?? ''
export const dropToken = () => sessionStorage.removeItem(tokenKey)

export class ApiError extends Error {
  code: Failure['code']
  constructor({ error, code }: Failure) {
    super(error)
    this.code = code
  }
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function api<A extends keyof Actions>(
  action: A,
  input: Actions[A]['input']
): Promise<Actions[A]['output']> {
  const file = input instanceof File
  const headers = new Headers({ 'X-Studio': encodeURIComponent(readToken()) })
  if (file) headers.set('X-Name', encodeURIComponent(input.name))
  else headers.set('Content-Type', 'application/json')
  const response = await fetch('/api/' + action, {
    method: 'POST',
    headers,
    body: file ? input : JSON.stringify(input)
  })
  const data = await response.json()
  if (!response.ok) throw new ApiError(data)
  return data
}
