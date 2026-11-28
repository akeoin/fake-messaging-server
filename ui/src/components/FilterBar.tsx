import { Search, X } from 'lucide-react'

type Filters = {
  from: string
  to: string
  q: string
}

type Props = {
  value: Filters
  onChange: (next: Filters) => void
}

/** Compact search for the left message column — not a full-width filter strip. */
export function FilterBar({ value, onChange }: Props) {
  return (
    <div className="shrink-0 border-b border-line bg-panel px-3 py-2.5">
      <label className="relative block">
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-mute">
          <Search size={15} strokeWidth={2} />
        </span>
        <input
          value={value.q}
          onChange={(e) => onChange({ ...value, q: e.target.value })}
          placeholder="Search messages"
          className="field-input h-9 w-full rounded-full pl-8 pr-8 text-sm"
          aria-label="Search messages"
        />
        {value.q ? (
          <button
            type="button"
            onClick={() => onChange({ ...value, q: '' })}
            className="absolute inset-y-0 right-1.5 my-auto inline-flex h-6 w-6 items-center justify-center rounded-full text-mute hover:bg-accent-soft hover:text-ink"
            aria-label="Clear search"
          >
            <X size={14} strokeWidth={2} />
          </button>
        ) : null}
      </label>
      {(value.from || value.to) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {value.from ? (
            <Chip label={`From ${value.from}`} onRemove={() => onChange({ ...value, from: '' })} />
          ) : null}
          {value.to ? (
            <Chip label={`To ${value.to}`} onRemove={() => onChange({ ...value, to: '' })} />
          ) : null}
        </div>
      )}
    </div>
  )
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent hover:bg-accent/20"
    >
      <span className="truncate">{label}</span>
      <X size={12} strokeWidth={2.25} />
    </button>
  )
}
