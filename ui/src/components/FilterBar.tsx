import { BookmarkPlus, Search, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import type { SourceOptions } from '../lib/api'

type Filters = {
  from: string
  to: string
  q: string
  /** `env:<name>`; empty = all. */
  source: string
}

type Props = {
  value: Filters
  onChange: (next: Filters) => void
  sources: SourceOptions
  /** Called when a field gets focus, to pick up new environments and addresses. */
  onOpenSources: () => void
}

type SavedFilter = { name: string; filters: Filters }

const SAVED_KEY = 'tingg.inbox.savedFilters'
const EMPTY: Filters = { from: '', to: '', q: '', source: '' }

/** Named filters kept in this browser only; not shared with teammates. */
const loadSaved = (): SavedFilter[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const trimmed = (f: Filters): Filters => ({ ...f, from: f.from.trim(), to: f.to.trim(), q: f.q.trim() })

const sameFilters = (a: Filters, b: Filters) => {
  const x = trimmed(a)
  const y = trimmed(b)
  return x.from === y.from && x.to === y.to && x.q === y.q && x.source === y.source
}

/** Search with saved filters, for the header: a saved filter restores search, From, To and environment. */
export function SearchBar({ value, onChange }: { value: Filters; onChange: (next: Filters) => void }) {
  const [saved, setSaved] = useState(loadSaved)
  const active = Boolean(value.from.trim() || value.to.trim() || value.q.trim() || value.source)
  const current = saved.find((s) => sameFilters(value, s.filters))

  const store = (next: SavedFilter[]) => {
    setSaved(next)
    localStorage.setItem(SAVED_KEY, JSON.stringify(next))
  }

  const saveCurrent = () => {
    const name = window.prompt('Name this filter')?.trim()
    if (!name) return
    // Same name replaces the old one.
    store([...saved.filter((s) => s.name !== name), { name, filters: trimmed(value) }])
  }

  return (
    <div className="flex w-full">
      <select
        value={current?.name ?? ''}
        onChange={(e) => {
          const pick = saved.find((x) => x.name === e.target.value)
          onChange(pick ? pick.filters : EMPTY)
        }}
        disabled={!saved.length}
        title={saved.length ? 'Saved filters' : 'No saved filters yet: set a filter, then click the bookmark'}
        className="field-input relative h-8 w-32 shrink-0 rounded-l-md rounded-r-none px-1.5 text-[13px] focus:z-10 disabled:text-mute"
        aria-label="Saved filters"
      >
        <option value="">Saved</option>
        {saved.map((x) => (
          <option key={x.name} value={x.name}>
            {x.name}
          </option>
        ))}
      </select>
      <TextField
        value={value.q}
        onChange={(q) => onChange({ ...value, q })}
        placeholder="Search all messages"
        label="Search messages"
        icon
        joined
      />
      {current ? (
        <IconButton
          label={`Delete saved filter ${current.name}`}
          onClick={() => store(saved.filter((x) => x.name !== current.name))}
          danger
        >
          <Trash2 size={14} strokeWidth={1.75} />
        </IconButton>
      ) : (
        <IconButton label="Save current filter" onClick={saveCurrent} disabled={!active}>
          <BookmarkPlus size={14} strokeWidth={1.75} />
        </IconButton>
      )}
    </div>
  )
}

/** From / To and environment, for the message column. */
export function FilterBar({ value, onChange, sources, onOpenSources }: Props) {
  // Without ENVIRONMENTS there is nothing to pick that From doesn't already cover.
  const hasEnvironments = sources.environments.length > 0

  return (
    <div className="shrink-0 space-y-1.5 border-b border-line bg-panel p-2.5">
      <div className="flex gap-1.5">
        <TextField
          value={value.from}
          onChange={(from) => onChange({ ...value, from })}
          placeholder="From"
          label="From contains"
          options={sources.from}
          onOpen={onOpenSources}
        />
        <TextField
          value={value.to}
          onChange={(to) => onChange({ ...value, to })}
          placeholder="To"
          label="To contains"
          options={sources.to}
          onOpen={onOpenSources}
        />
      </div>
      {hasEnvironments ? (
        <select
          value={value.source}
          onChange={(e) => onChange({ ...value, source: e.target.value })}
          onFocus={onOpenSources}
          onPointerDown={onOpenSources}
          className="field-input h-8 w-full rounded-md px-1.5 text-[13px]"
          aria-label="Filter by environment"
        >
          <option value="">All environments</option>
          {sources.environments.map((name) => (
            <option key={name} value={`env:${name}`}>
              {name}
            </option>
          ))}
        </select>
      ) : null}
    </div>
  )
}

export function TextField({
  value,
  onChange,
  placeholder,
  label,
  icon = false,
  options,
  onOpen,
  joined = false,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
  label: string
  icon?: boolean
  /** Suggestions shown while typing (native datalist); any text is still allowed. */
  options?: string[]
  /** Called on focus, to pick up addresses that arrived since the last load. */
  onOpen?: () => void
  /** Square corners and shared borders, between other controls. */
  joined?: boolean
}) {
  const listId = options ? `filter-${placeholder.toLowerCase()}-options` : undefined
  return (
    <label className={`relative block min-w-0 flex-1 focus-within:z-10 ${joined ? '-ml-px' : ''}`}>
      {icon ? (
        <Search
          size={14}
          strokeWidth={2}
          className="pointer-events-none absolute inset-y-0 left-2 my-auto text-mute"
        />
      ) : null}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={onOpen}
        list={listId}
        placeholder={placeholder}
        className={`field-input h-8 w-full pr-7 text-[13px] ${joined ? 'rounded-none' : 'rounded-md'} ${icon ? 'pl-7' : 'pl-2'}`}
        aria-label={label}
      />
      {options ? (
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      ) : null}
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute inset-y-0 right-1 my-auto inline-flex h-6 w-6 items-center justify-center rounded text-mute hover:text-ink"
          aria-label={`Clear ${placeholder.toLowerCase()}`}
        >
          <X size={13} strokeWidth={2} />
        </button>
      ) : null}
    </label>
  )
}

function IconButton({
  label,
  onClick,
  disabled = false,
  danger = false,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  danger?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`field-input -ml-px inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-l-none rounded-r-md text-mute focus:z-10 disabled:opacity-40 ${
        danger ? 'hover:text-danger' : 'hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}
