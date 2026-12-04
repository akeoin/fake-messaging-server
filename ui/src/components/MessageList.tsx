import { useEffect, useRef } from 'react'
import { ChannelIcon, channelLabel } from './ChannelIcon'
import { parseFrom } from './SenderAvatar'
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

/** Time for today's messages, date otherwise; the full timestamp is in the tooltip. */
function formatTime(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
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
              className={`flex w-full gap-2.5 border-b border-line px-3 py-2 text-left ${
                selected ? 'row-selected' : 'bg-panel hover:bg-paper'
              }`}
            >
              <span title={channelLabel(m.channel)} className="pt-[3px]">
                <ChannelIcon channel={m.channel} size={14} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline gap-1.5">
                  <span className="shrink-0 truncate text-[13px] font-medium text-ink max-w-[60%]">
                    {name}
                  </span>
                  {m.to?.length ? (
                    <span className="min-w-0 flex-1 truncate text-xs text-mute">→ {m.to.join(', ')}</span>
                  ) : (
                    <span className="flex-1" />
                  )}
                  <time
                    dateTime={m.receivedAt}
                    title={new Date(m.receivedAt).toLocaleString()}
                    className="shrink-0 text-[11px] text-mute tabular-nums"
                  >
                    {formatTime(m.receivedAt)}
                  </time>
                </span>
                <span className="block truncate text-[13px] text-mute">{preview(m)}</span>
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
