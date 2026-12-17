import { userInfo } from 'node:os'
import { decode } from '../shared/text.ts'
import { SourceError } from './source.ts'

const pattern =
  /^postgres(?:ql)?:\/\/(?:(?<user>[^:]*?)(?::(?<password>.*))?@)?(?:\[(?<ipv6>[\da-f:.]+)\]|(?<name>[^\s@:/?#[\]]+))(?::(?<port>\d+))?\/(?<database>[^?#]+)(?:\?(?<query>.*))?$/is

const tlsModes = new Map<string, 'off' | 'encrypt' | 'verify'>([
  ['disable', 'off'],
  ['allow', 'verify'],
  ['prefer', 'verify'],
  ['require', 'verify'],
  ['no-verify', 'encrypt'],
  ['verify-ca', 'verify'],
  ['verify-full', 'verify']
])

export function parseConnection(uri: string) {
  if (/(\[|%5B)YOUR-PASSWORD(\]|%5D)/i.test(uri))
    throw new SourceError('Replace [YOUR-PASSWORD] with your database password.')
  const parts = pattern.exec(uri)?.groups
  const host = parts?.ipv6 ?? parts?.name
  if (!parts?.database || !host)
    throw new SourceError('Write the URI as postgresql://user:password@host:5432/database.')
  const port = Number(parts.port ?? 5432)
  if (port < 1 || port > 65_535) throw new SourceError('Use a port from 1 to 65535.')
  const local = ['localhost', '127.0.0.1', '::1'].includes(host.toLowerCase())
  if (!local && !parts.user) throw new SourceError('Add the database user to the URI.')
  if (!local && !parts.password) throw new SourceError('Add the database password to the URI.')
  const options = new URLSearchParams(parts.query)
  const mode = options.get('sslmode') ?? (local ? 'disable' : 'verify-full')
  const tls = tlsModes.get(mode)
  if (!tls) throw new SourceError('Set sslmode to disable, no-verify or verify-full.')
  return {
    host,
    port,
    user: parts.user ? decode(parts.user) : userInfo().username,
    password: decode(parts.password ?? ''),
    database: decode(parts.database),
    tls,
    root: options.get('sslrootcert')
  }
}
