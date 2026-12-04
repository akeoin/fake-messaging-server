import { LogOut, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FilterBar, SearchBar } from '../components/FilterBar'
import { MessageList } from '../components/MessageList'
import { MessagePane } from '../components/MessagePane'
import { SmppRealismMenu } from '../components/SmppRealismMenu'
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
  const [sources, setSources] = useState<SourceOptions>({
    environments: [],
    from: [],
    to: [],
  })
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
      // Trimmed like the server does: a blank search must not count as a filter, or
      // "Clear filtered" would clear the whole inbox.
      from: debounced.from.trim() || undefined,
      to: debounced.to.trim() || undefined,
      q: debounced.q.trim() || undefined,
      env: debounced.source.startsWith('env:') ? debounced.source.slice(4) : undefined,
    }),
    [debounced],
  )

  const loadPage = useCallback(
    async (offset: number, append: boolean, limit = PAGE) => {
      setError('')
      try {
        const res = await api.messages({
          ...queryBase,
          limit: String(limit),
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

  const filtered = Object.values(queryBase).some(Boolean)

  /** Reloads what is loaded so far (not just page one), so the selection and scroll survive. */
  const reloadShown = () => loadPage(0, false, Math.max(offsetRef.current, PAGE))

  /** Runs a delete, reloads, then shows the error (a reload clears errors first). */
  const runDelete = async (action: () => Promise<unknown>, failure: string) => {
    let failed = false
    await action().catch(() => {
      failed = true
    })
    await reloadShown()
    if (failed) setError(failure)
  }

  const clearShown = () => {
    const what = filtered
      ? `Delete the ${total} messages matching the current filter?`
      : `Delete all ${total} messages? The inbox is shared: this clears it for everyone.`
    if (window.confirm(what)) {
      void runDelete(() => api.deleteMessages(queryBase), 'Could not delete messages')
    }
  }

  const deleteMessage = (id: string) =>
    void runDelete(() => api.deleteMessage(id), 'Could not delete the message')

  const reloadShownRef = useRef(reloadShown)
  reloadShownRef.current = reloadShown

  useEffect(() => {
    if (!filtered) {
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
  }, [filtered, loadPage])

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
    let deletedReload: ReturnType<typeof setTimeout> | undefined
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
        // Someone deleted messages: reload (throttled, so a run of deletes is one reload).
        // The ref holds the current filters; this handler outlives renders.
        onDeleted: () => {
          setLive(true)
          if (deletedReload !== undefined) return
          deletedReload = setTimeout(() => {
            deletedReload = undefined
            void reloadShownRef.current()
          }, 500)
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
      clearTimeout(deletedReload)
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
      <header className="flex items-center gap-3 border-b border-line bg-header px-3 py-1.5">
        <TinggMark className="h-7 shrink-0 text-ink" />

        <div className="mx-auto w-full max-w-xl">
          <SearchBar value={filters} onChange={setFilters} />
        </div>

        <div className="flex shrink-0 items-center gap-3">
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
          <SmppRealismMenu />
          <ThemeToggle />
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] text-mute hover:bg-paper hover:text-ink"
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
            <footer className="shrink-0 border-t border-line bg-panel px-3 py-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <button
                  type="button"
                  onClick={clearShown}
                  // Not while the list is catching up with a filter change: the count would be stale.
                  disabled={!total || loading || filters !== debounced}
                  title={filtered ? 'Delete the messages matching the filter' : 'Delete every message'}
                  className="-ml-1.5 mr-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-mute hover:bg-danger-soft hover:text-danger disabled:pointer-events-none disabled:opacity-40"
                >
                  <Trash2 size={13} strokeWidth={1.75} />
                  {filtered ? 'Clear filtered' : 'Clear inbox'}
                </button>
                <span className="text-xs tabular-nums text-mute">
                  {messages.length < total
                    ? `${messages.length.toLocaleString()} of ${total.toLocaleString()}`
                    : `${total.toLocaleString()} ${total === 1 ? 'message' : 'messages'}`}
                </span>
              </div>
            </footer>
          </div>
        }
        right={<MessagePane message={selected} onDelete={deleteMessage} />}
      />
    </div>
  )
}
