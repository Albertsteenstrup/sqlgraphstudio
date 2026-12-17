import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type SyntheticEvent,
  type ToggleEvent
} from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CircleAlert,
  Copy,
  Eye,
  Repeat2,
  Search,
  Table2,
  X,
  type LucideIcon
} from 'lucide-react'
import { between } from './format.ts'
import type { Edge, Field, Table, Tone } from './types.ts'

type IconButtonProps = Omit<ComponentProps<'button'>, 'type' | 'className' | 'title'> & {
  icon: LucideIcon
  label: string
}

export function IconButton({ icon: Icon, label, ...props }: IconButtonProps) {
  return (
    <button type="button" className="icon" title={label} aria-label={label} {...props}>
      <Icon size={16} />
    </button>
  )
}

type SearchBoxProps = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type'> & {
  label: string
  value: string
  set: (value: string) => void
  shortcut?: string
}

export function SearchBox({ label, value, set, shortcut, ...props }: SearchBoxProps) {
  return (
    <label className="search">
      <Search size={15} />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={e => set(e.target.value)}
        {...props}
      />
      {shortcut && !value && <kbd>{shortcut}</kbd>}
    </label>
  )
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    node?.querySelector('input')?.focus()
    return () => node?.close()
  }, [])
  return (
    <dialog ref={dialog} onClose={close} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <IconButton icon={X} label="Close" onClick={() => dialog.current?.close()} />
      </header>
      {children}
    </dialog>
  )
}

type PopupProps = Omit<ComponentProps<'button'>, 'type'> & { face: ReactNode }

export const closePopup = (e: SyntheticEvent) => e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()

export function Popup({ face, children, ...props }: PopupProps) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)

  function place({ newState, currentTarget: { style } }: ToggleEvent<HTMLDivElement>) {
    const box = button.current?.getBoundingClientRect()
    if (!box || newState === 'closed') return
    setOpen(true)
    const below = box.y < innerHeight / 2
    style.left = between(142, box.x + box.width / 2, innerWidth - 142) + 'px'
    style.top = below ? box.bottom + 6 + 'px' : 'auto'
    style.bottom = below ? 'auto' : innerHeight - box.y + 6 + 'px'
    style.maxHeight = (below ? innerHeight - box.bottom : box.y) - 14 + 'px'
  }
  function settle({ newState, currentTarget }: ToggleEvent<HTMLDivElement>) {
    if (newState === 'closed') setOpen(false)
    else currentTarget.querySelector('button')?.focus()
  }
  return (
    <>
      <button type="button" ref={button} popoverTarget={id} {...props}>
        {face}
      </button>
      <div id={id} popover="auto" className="popup" onBeforeToggle={place} onToggle={settle}>
        {open && children}
      </div>
    </>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    children && (
      <div className="notice" role="alert">
        <CircleAlert size={16} />
        {children}
      </div>
    )
  )
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>

type TabsProps<T extends string> = {
  label: string
  value: T
  set: (value: T) => void
  items: readonly (readonly [value: T, name: string, icon?: LucideIcon])[]
}

export function Tabs<T extends string>({ label, value, set, items }: TabsProps<T>) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      {items.map(([id, name, Icon]) => (
        <button type="button" key={id} aria-label={name} aria-pressed={id === value} onClick={() => set(id)}>
          {Icon && <Icon size={15} />}
          <span>{name}</span>
        </button>
      ))}
    </div>
  )
}

export function TableIcon({ table, tone = table.group?.tone ?? 'teal' }: { table: Table; tone?: Tone | undefined }) {
  const Icon = table.view ? Eye : Table2
  return <Icon size={15} className={'tone ' + tone} />
}

export function TableName({ table, tone }: { table: Table; tone?: Tone }) {
  return (
    <span className="table-name" title={table.id}>
      <TableIcon table={table} tone={tone} />
      <span className="clip">{table.label}</span>
    </span>
  )
}

export const warm = (heat: (on: boolean) => void) => ({
  onPointerEnter: () => heat(true),
  onPointerLeave: () => heat(false),
  onFocus: () => heat(true),
  onBlur: () => heat(false)
})

type FieldRowProps = { field: Field; show: () => void; heat: (on: boolean) => void }

export function FieldRow({ field, show, heat }: FieldRowProps) {
  const parts = (
    <>
      <code className="clip" title={field.name}>
        {field.name}
      </code>
      <small className="clip" title={field.type}>
        {field.type}
      </small>
      {field.pk && (
        <b className="pk" title="Primary key">
          PK
        </b>
      )}
      {field.fk && (
        <b className="fk" title="Foreign key">
          FK
        </b>
      )}
      {field.ref && (
        <b className="ref" title="Referenced by a foreign key">
          REF
        </b>
      )}
    </>
  )
  if (!field.fk && !field.ref) return <div className="field">{parts}</div>
  return (
    <button type="button" className="field" onClick={show} {...warm(heat)}>
      {parts}
    </button>
  )
}

type LinkRowProps = Omit<ComponentProps<'button'>, 'type' | 'className'> & { table: Table; link: Edge }

export function LinkRow({ table, link, ...props }: LinkRowProps) {
  const Icon = link.other === table ? Repeat2 : link.out ? ArrowUpRight : ArrowDownLeft
  const [from, to] = link.out ? [link.keys, link.target] : [link.target, link.keys]
  return (
    <button type="button" className="link-row" {...props}>
      <Icon size={16} className={link.out ? 'out' : 'in'} />
      <span>
        <strong>{link.other.label}</strong>
        <code>
          {from.join(', ')} → {to.join(', ')}
        </code>
      </span>
    </button>
  )
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [text, set] = useState(label)
  async function copy() {
    await navigator.clipboard.writeText(value).then(
      () => set('Copied'),
      () => set('Copy failed')
    )
    setTimeout(() => set(label), 1400)
  }
  return (
    <button type="button" onClick={copy}>
      <Copy size={14} />
      {text}
    </button>
  )
}
