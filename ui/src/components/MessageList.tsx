import { useEffect, useRef } from 'react'
import { SenderAvatar, parseFrom } from './SenderAvatar'
import type { Message } from '../lib/api'

type Props = {
  messages: Message[]
  selectedId: string | null
  onSelect: (id: string) => void
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
}

function preview(m: Message) {
  if (m.subject) return m.subject
  if (m.template) return m.template
  if (m.body) return m.body
  return '(empty)'
}

function formatTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function MessageList({
  messages,
  selectedId,
  onSelect,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: Props) {
  const scrollerRef = useRef<HTMLUListElement>(null)
  const sentinelRef = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (!onLoadMore || !hasMore) return
    const root = scrollerRef.current
    const sentinel = sentinelRef.current
    if (!root || !sentinel) return

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting) && !loadingMore) {
          onLoadMore()
        }
      },
      { root, rootMargin: '120px' },
    )
    io.observe(sentinel)
    return () => io.disconnect()
  }, [onLoadMore, hasMore, loadingMore, messages.length])

  if (!messages.length) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-sm text-mute">
        No messages
      </div>
    )
  }

  return (
    <ul
      ref={scrollerRef}
      className="h-full overflow-y-auto"
      role="listbox"
      aria-label="Messages"
    >
      {messages.map((m) => {
        const selected = m.id === selectedId
        const { name } = parseFrom(m.from)
        return (
          <li key={m.id}>
            <button
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => onSelect(m.id)}
              className={`flex w-full gap-3 border-b border-line px-4 py-3.5 text-left transition-colors ${
                selected ? 'row-selected' : 'bg-panel hover:bg-paper'
              }`}
            >
              <SenderAvatar from={m.from} channel={m.channel} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-ink">{name}</span>
                  <span className="shrink-0 text-xs text-mute tabular-nums">
                    {formatTime(m.receivedAt)}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-xs text-mute">
                  {m.to?.length ? m.to.join(', ') : '—'}
                </span>
                <span className="mt-1 block truncate text-sm text-ink/75">{preview(m)}</span>
              </span>
            </button>
          </li>
        )
      })}
      <li ref={sentinelRef} className="px-4 py-3 text-center text-xs text-mute" aria-hidden>
        {loadingMore ? 'Loading…' : hasMore ? 'Scroll for more' : null}
      </li>
    </ul>
  )
}
