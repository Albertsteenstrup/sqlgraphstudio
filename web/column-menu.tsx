import { useState, type SubmitEvent, type SyntheticEvent } from 'react'
import { ArrowDown, ArrowUp, ArrowDownAZ, ArrowDownZA, ChevronDown, ListFilter } from 'lucide-react'
import { blank, conditions, isCondition, valuesQuery } from './filters.ts'
import { textOf } from './format.ts'
import { useQuery } from './query.ts'
import { useStudio } from './studio.tsx'
import type { Filter, Route } from './types.ts'
import { closePopup, Empty, Notice, Popup, SearchBox } from './ui.tsx'

export type Place = Omit<Extract<Route, { at: 'rows' }>, 'at'>
type MenuProps = { place: Place; column: string }

const { compare } = new Intl.Collator(undefined, { numeric: true })
const sorts = [
  { desc: false, name: 'Sort A to Z', Icon: ArrowDownAZ },
  { desc: true, name: 'Sort Z to A', Icon: ArrowDownZA }
]

function Menu({ place, column }: MenuProps) {
  const { db, go } = useStudio()
  const { table, filters, sort } = place
  const own = filters.filter(filter => filter.column === column)
  const others = filters.filter(filter => filter.column !== column)
  const [condition, setCondition] = useState(own.find(({ rule }) => isCondition(rule)))
  const [list, setList] = useState<Filter>(
    own.find(({ rule }) => !isCondition(rule)) ?? { column, rule: 'except', values: [] }
  )
  const [term, setTerm] = useState('')
  const { data, error, loading } = useQuery(valuesQuery(db.engine, table, column, others, term), term ? 220 : 0)
  const found = data?.rows.map(([value]) => textOf(value)) ?? []
  const options = [...new Set(term ? found : [...list.values, ...found])].toSorted(compare)
  const { inputs } = condition && isCondition(condition.rule) ? conditions[condition.rule] : { inputs: 0 }

  function apply(e: SyntheticEvent, next: Partial<Place>) {
    closePopup(e)
    go({ at: 'rows', ...place, ...next })
  }
  function submit(e: SubmitEvent) {
    e.preventDefault()
    apply(e, { filters: [...others, ...(condition ? [condition] : []), ...(list.values.length ? [list] : [])] })
  }
  const toggle = (value: string) =>
    setList({
      ...list,
      values: list.values.includes(value) ? list.values.filter(other => other !== value) : [...list.values, value]
    })

  return (
    <form className="column-menu" onSubmit={submit}>
      {sorts.map(({ desc, name, Icon }) => {
        const pressed = sort?.column === column && sort.desc === desc
        return (
          <button
            type="button"
            key={name}
            aria-pressed={pressed}
            onClick={e => apply(e, { sort: pressed ? undefined : { column, desc } })}
          >
            <Icon size={15} />
            {name}
          </button>
        )
      })}
      <label>
        Filter by condition
        <select
          value={condition?.rule ?? ''}
          onChange={({ target: { value: rule } }) =>
            setCondition(isCondition(rule) ? { column, rule, values: condition?.values ?? [''] } : undefined)
          }
        >
          <option value="">None</option>
          {Object.entries(conditions).map(([rule, { label }]) => (
            <option key={rule} value={rule}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {condition &&
        Array.from({ length: inputs }, (_, i) => (
          <input
            key={i}
            aria-label={i ? 'Second value' : 'Value'}
            placeholder="Value"
            required
            value={condition.values[i] ?? ''}
            onChange={e => {
              const values = Array.from({ length: inputs }, (_each, j) => condition.values[j] ?? '')
              setCondition({ ...condition, values: values.with(i, e.target.value) })
            }}
          />
        ))}
      <fieldset>
        <legend>Filter by values</legend>
        <div className="line">
          <button type="button" onClick={() => setList({ ...list, rule: 'except', values: [] })}>
            Select all
          </button>
          <button type="button" onClick={() => setList({ ...list, rule: 'only', values: [] })}>
            Clear
          </button>
        </div>
        <SearchBox label="Search values" value={term} set={setTerm} />
        <Notice>{error}</Notice>
        <div className="values" aria-busy={loading}>
          {options.map(value => (
            <label key={value}>
              <input
                type="checkbox"
                checked={list.values.includes(value) === (list.rule === 'only')}
                onChange={() => toggle(value)}
              />
              <span className="clip">{value || blank}</span>
            </label>
          ))}
          {!options.length && !error && <Empty>{loading ? 'Loading values…' : 'No values'}</Empty>}
        </div>
        {data?.more && <small>The 200 most common values. Search to find others.</small>}
      </fieldset>
      <button className="primary" disabled={list.rule === 'only' && !list.values.length}>
        OK
      </button>
    </form>
  )
}

export function ColumnMenu({ place, column }: MenuProps) {
  const filtered = place.filters.some(filter => filter.column === column)
  const sort = place.sort?.column === column ? place.sort : null
  const Icon = filtered ? ListFilter : sort ? (sort.desc ? ArrowUp : ArrowDown) : ChevronDown
  return (
    <Popup
      className="icon menu"
      aria-label={'Sort and filter ' + column}
      aria-pressed={filtered || sort !== null}
      face={<Icon size={13} />}
    >
      <Menu place={place} column={column} />
    </Popup>
  )
}
