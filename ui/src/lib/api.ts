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

/** Email attachment metadata (`meta.attachments`); bytes come from the download URL. */
export type AttachmentInfo = { filename: string; contentType: string; size: number }

export type MessageListResponse = {
  data: Message[]
  total: number
  limit: number
  offset: number
}

/** Inbox filter options: environment names and From / To suggestions. */
export type SourceOptions = { environments: string[]; from: string[]; to: string[] }

/** SMPP realism: answer like a real SMSC. One setting for the whole server, reset on restart. */
export type SmppSettings = { enabled: boolean; maxTps: number; undeliverable: string[] }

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
  environments: () => request<SourceOptions>('/environments'),
  raw: async (id: string) => {
    const res = await fetch(`/messages/${encodeURIComponent(id)}/raw`, { credentials: 'include' })
    if (!res.ok) throw new Error(res.statusText)
    return res.text()
  },
  messages: (params: Record<string, string | undefined>) =>
    request<MessageListResponse>(`/messages${query(params)}`),
  /** Deletes what the filters match; no filter clears the whole inbox. */
  deleteMessages: (params: Record<string, string | undefined>) =>
    request<{ deleted: number }>(`/messages${query(params)}`, { method: 'DELETE' }),
  deleteMessage: (id: string) =>
    request<void>(`/messages/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  smppSettings: () => request<SmppSettings>('/settings/smpp'),
  saveSmppSettings: (settings: SmppSettings) =>
    request<SmppSettings>('/settings/smpp', { method: 'PUT', body: JSON.stringify(settings) }),
}

function query(params: Record<string, string | undefined>) {
  const q = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v) q.set(k, v)
  })
  const qs = q.toString()
  return qs ? `?${qs}` : ''
}

/** Live push via SSE (cookies). Prefer this over polling. */
export function subscribeMessageEvents(handlers: {
  onMessage?: (message: Message) => void
  onDeleted?: () => void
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

  es.addEventListener('deleted', () => {
    handlers.onDeleted?.()
  })

  es.onerror = () => {
    handlers.onError?.()
  }

  return () => es.close()
}
