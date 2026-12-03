import { LogOut } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FilterBar } from '../components/FilterBar'
import { MessageList } from '../components/MessageList'
import { MessagePane } from '../components/MessagePane'
import { SplitPane } from '../components/SplitPane'
import { ThemeToggle } from '../components/ThemeToggle'
import { TinggMark } from '../components/TinggMark'
import { api, subscribeMessageEvents, type Message, type SourceOptions } from '../lib/api'

type Filters = { from: string; to: string; q: string; source: string }

const PAGE = 40

export function InboxPage() {
  const navigate = useNavigate()
  const [filters, setFilters] = useState<Filters>({ from: '', to: '', q: '', source: '' })
  const [debounced, setDebounced] = useState(filters)
  const [messages, setMessages] = useState<Message[]>([])
  const [total, setTotal] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [live, setLive] = useState(false)
  const [sources, setSources] = useState<SourceOptions>({ environments: [], senders: [] })
  const offsetRef = useRef(0)
  const loadingMoreRef = useRef(false)
  /** Set while a filter is active: live messages then reload the filtered list. */
  const reloadRef = useRef<(() => void) | null>(null)

  const loadSources = useCallback(() => {
    api.environments().then(setSources, () => {})
  }, [])

  useEffect(loadSources, [loadSources])

  useEffect(() => {
    const t = setTimeout(() => setDebounced(filters), 250)
    return () => clearTimeout(t)
  }, [filters])

  const queryBase = useMemo(
    () => ({
      from: debounced.from || undefined,
      to: debounced.to || undefined,
      q: debounced.q || undefined,
      env: debounced.source.startsWith('env:') ? debounced.source.slice(4) : undefined,
      sender: debounced.source.startsWith('sender:') ? debounced.source.slice(7) : undefined,
    }),
    [debounced],
  )

  const loadPage = useCallback(
    async (offset: number, append: boolean) => {
      setError('')
      try {
        const res = await api.messages({
          ...queryBase,
          limit: String(PAGE),
          offset: String(offset),
        })
        setTotal(res.total)
        setMessages((prev) => (append ? [...prev, ...res.data] : res.data))
        offsetRef.current = offset + res.data.length
        if (!append) {
          setSelectedId((prev) =>
            prev && res.data.some((m) => m.id === prev) ? prev : null,
          )
        }
      } catch (e) {
        const status = (e as Error & { status?: number }).status
        if (status === 401) {
          navigate('/login', { replace: true })
          return
        }
        setError('Could not load messages')
      }
    },
    [queryBase, navigate],
  )

  useEffect(() => {
    setLoading(true)
    offsetRef.current = 0
    void loadPage(0, false).finally(() => setLoading(false))
  }, [loadPage])

  const hasMore = messages.length < total

  useEffect(() => {
    if (!Object.values(queryBase).some(Boolean)) {
      reloadRef.current = null
      return
    }
    // Throttled: a bulk send must not burst past the API rate limit.
    let pending: ReturnType<typeof setTimeout> | undefined
    reloadRef.current = () => {
      if (pending !== undefined) return
      pending = setTimeout(() => {
        pending = undefined
        void loadPage(0, false)
      }, 500)
    }
    return () => clearTimeout(pending)
  }, [queryBase, loadPage])

  const onLoadMore = useCallback(() => {
    if (loadingMoreRef.current || !hasMore) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    void loadPage(offsetRef.current, true).finally(() => {
      loadingMoreRef.current = false
      setLoadingMore(false)
    })
  }, [hasMore, loadPage])

  useEffect(() => {
    let stop = () => {}
    let retry: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    const connect = () => {
      stop = subscribeMessageEvents({
        onMessage: (msg) => {
          setLive(true)
          // The server applies filters; re-ask it rather than show an unfiltered message.
          if (reloadRef.current) {
            reloadRef.current()
            return
          }
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.id)) return prev
            return [msg, ...prev]
          })
          setTotal((t) => t + 1)
          offsetRef.current += 1
        },
        onCleared: () => {
          setLive(true)
          setMessages([])
          setTotal(0)
          setSelectedId(null)
          offsetRef.current = 0
        },
        // The server ends the stream when the access token expires (or restarts): refresh the
        // login and reconnect; only a rejected refresh sends the user back to the code screen.
        onError: () => {
          stop()
          setLive(false)
          api.refresh().then(
            () => {
              if (!cancelled) connect()
            },
            (e: Error & { status?: number }) => {
              if (cancelled) return
              if (e.status === 401) navigate('/login', { replace: true })
              else retry = setTimeout(connect, 5000)
            },
          )
        },
      })
      setLive(true)
    }
    connect()
    return () => {
      cancelled = true
      clearTimeout(retry)
      stop()
    }
  }, [navigate])

  const selected = useMemo(
    () => messages.find((m) => m.id === selectedId) ?? null,
    [messages, selectedId],
  )

  const logout = async () => {
    try {
      await api.logout()
    } finally {
      navigate('/login', { replace: true })
    }
  }

  return (
    <div className="flex h-full flex-col bg-paper">
      <header className="flex items-center gap-3 border-b border-line bg-header px-4 py-2.5">
        <TinggMark className="h-8 text-ink" />

        <div className="ml-auto flex items-center gap-3">
          <span
            className="inline-flex items-center gap-2 text-xs text-mute"
            title={live ? 'Live updates connected' : 'Live updates disconnected'}
          >
            <span className="relative flex h-2 w-2">
              {live ? (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-secondary opacity-40" />
              ) : null}
              <span
                className={`relative inline-flex h-2 w-2 rounded-full ${
                  live ? 'bg-secondary' : 'bg-danger'
                }`}
              />
            </span>
            <span className={live ? 'text-ink/70' : 'text-danger'}>
              {live ? 'Live' : 'Offline'}
            </span>
          </span>
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-sm text-mute hover:bg-accent-soft hover:text-ink"
          >
            <LogOut size={16} strokeWidth={1.75} />
            Sign out
          </button>
        </div>
      </header>

      {error ? (
        <div className="border-b border-line bg-danger-soft px-4 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <SplitPane
        left={
          <div className="flex min-h-0 flex-1 flex-col">
            <FilterBar
              value={filters}
              onChange={setFilters}
              sources={sources}
              onOpenSources={loadSources}
            />
            <div className="min-h-0 flex-1">
              {loading && !messages.length ? (
                <div className="flex h-full items-center justify-center text-sm text-mute">
                  Loading…
                </div>
              ) : (
                <MessageList
                  messages={messages}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  hasMore={hasMore}
                  loadingMore={loadingMore}
                  onLoadMore={onLoadMore}
                />
              )}
            </div>
            <footer className="shrink-0 border-t border-line bg-panel px-4 py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[11px] font-medium uppercase tracking-wider text-mute">
                  Messages
                </span>
                <span className="font-sans text-sm font-semibold tabular-nums text-ink">
                  {messages.length.toLocaleString()}
                  <span className="font-normal text-mute"> / {total.toLocaleString()}</span>
                </span>
              </div>
            </footer>
          </div>
        }
        right={<MessagePane message={selected} />}
      />
    </div>
  )
}
