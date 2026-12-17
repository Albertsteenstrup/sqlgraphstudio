import { TableId } from './schema.ts'

export const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"'

export const tableId = (schema: string | null, name: string) =>
  TableId.parse(schema === null ? quote(name) : quote(schema) + '.' + quote(name))

export function decode(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
