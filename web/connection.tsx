import { useState, type SubmitEvent } from 'react'
import type { Catalog } from '../shared/schema.ts'
import { api, ApiError, dropToken, hasToken, keepToken, messageOf } from './api.ts'
import { Modal, Notice, Tabs } from './ui.tsx'

type ConnectionProps = { load: (catalog: Catalog) => void; close: () => void }

export function Connection({ load, close }: ConnectionProps) {
  const [kind, setKind] = useState<'postgres' | 'sqlite'>('postgres')
  const [error, setError] = useState('')
  const [untrusted, setUntrusted] = useState(false)
  const [busy, setBusy] = useState(false)

  async function attempt(connect: () => Promise<Catalog>) {
    setError('')
    setBusy(true)
    try {
      load(await connect())
      close()
    } catch (problem) {
      setError(messageOf(problem))
      if (problem instanceof ApiError && problem.code === 'certificate') setUntrusted(true)
    }
    setBusy(false)
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const file = form.get('file')
    const root = form.get('root')
    void attempt(async () => {
      const { catalog, token } =
        file instanceof File
          ? await api('sqlite', file)
          : await api('postgres', {
              uri: String(form.get('uri')),
              ca: root instanceof File && root.size ? await root.text() : null,
              unverified: form.has('unverified')
            })
      keepToken(token)
      return catalog
    })
  }

  const disconnect = () =>
    attempt(async () => {
      const catalog = await api('disconnect', null)
      dropToken()
      return catalog
    })

  return (
    <Modal title="Connect a database" close={close}>
      <Tabs
        label="Database type"
        value={kind}
        set={next => {
          setKind(next)
          setError('')
        }}
        items={[
          ['postgres', 'PostgreSQL'],
          ['sqlite', 'SQLite']
        ]}
      />
      <form className="connection" onSubmit={submit}>
        {kind === 'postgres' ? (
          <>
            <label>
              Connection URI
              <input
                name="uri"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="postgresql://user:password@host:5432/database"
                required
              />
            </label>
            <small>
              Works with Supabase, Neon, RDS and any PostgreSQL server. On Supabase, copy the session pooler URI from
              Connect.
            </small>
          </>
        ) : (
          <>
            <label>
              SQLite file
              <input key="file" name="file" type="file" accept=".db,.sqlite,.sqlite3" required />
            </label>
            <small>Up to 64 MiB. Changes that are still in a -wal file are not included.</small>
          </>
        )}
        <Notice>{error}</Notice>
        {kind === 'postgres' && untrusted && (
          <>
            <label>
              Add the root certificate
              <input name="root" type="file" accept=".pem,.crt,.cer" />
            </label>
            <label className="check">
              <input name="unverified" type="checkbox" />
              <span>
                Connect without checking the certificate
                <small>The connection is encrypted, but the server’s identity is not proven.</small>
              </span>
            </label>
          </>
        )}
        <small>Read-only. Connection details stay in memory on this computer.</small>
        <div className="line">
          {hasToken() && (
            <button type="button" onClick={disconnect} disabled={busy}>
              Disconnect
            </button>
          )}
          <button className="primary push" disabled={busy}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
