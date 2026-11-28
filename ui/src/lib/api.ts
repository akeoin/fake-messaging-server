export type Channel = 'sms' | 'email' | 'whatsapp'

export type Message = {
  id: string
  receivedAt: string
  channel: Channel
  contentType: 'text' | 'html' | 'template'
  from: string | null
  to: string[]
  subject: string | null
  body: string | null
  html: string | null
  template: string | null
  params: Record<string, unknown> | null
  messageId: string | null
  meta: Record<string, unknown> | null
}

export type MessageListResponse = {
  data: Message[]
  total: number
  limit: number
  offset: number
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
    ...init,
  })

  if (res.status === 204) {
    return undefined as T
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || res.statusText)
    ;(err as Error & { status?: number }).status = res.status
    throw err
  }
  return data as T
}

export const api = {
  me: () => request<{ ok: boolean }>('/auth/me'),
  login: (code: string) =>
    request<{ ok: boolean }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  refresh: () => request<{ ok: boolean }>('/auth/refresh', { method: 'POST' }),
  messages: (params: Record<string, string | undefined>) => {
    const q = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v) q.set(k, v)
    })
    const qs = q.toString()
    return request<MessageListResponse>(`/messages${qs ? `?${qs}` : ''}`)
  },
}

/** Live push via SSE (cookies). Prefer this over polling. */
export function subscribeMessageEvents(handlers: {
  onMessage?: (message: Message) => void
  onCleared?: () => void
  onError?: () => void
}) {
  const es = new EventSource('/events/messages', { withCredentials: true })

  es.addEventListener('message', (ev) => {
    try {
      handlers.onMessage?.(JSON.parse((ev as MessageEvent).data) as Message)
    } catch {
      /* ignore bad payload */
    }
  })

  es.addEventListener('cleared', () => {
    handlers.onCleared?.()
  })

  es.onerror = () => {
    handlers.onError?.()
  }

  return () => es.close()
}
