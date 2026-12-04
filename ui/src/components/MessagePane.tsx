import { Download, Paperclip, Trash2 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { SenderAvatar } from './SenderAvatar'
import { api, type AttachmentInfo, type Message } from '../lib/api'

type Tab = 'html' | 'text' | 'raw'
const TAB_LABEL: Record<Tab, string> = {
  html: 'HTML',
  text: 'Text',
  raw: 'Raw',
}

/** Links in an email open in a new tab instead of inside the sandboxed frame. */
const BASE = '<base target="_blank">'
const withBaseTarget = (html: string) => {
  // indexOf, not /<head[^>]*>/: that regex backtracks quadratically on crafted HTML.
  const head = html.toLowerCase().indexOf('<head')
  const end = head === -1 ? -1 : html.indexOf('>', head)
  return end === -1 ? BASE + html : html.slice(0, end + 1) + BASE + html.slice(end + 1)
}

const fileSize = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 ** 2).toFixed(1)} MB`

const fullTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

type Props = { message: Message | null; onDelete: (id: string) => void }

export function MessagePane({ message, onDelete }: Props) {
  if (!message) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-mute">
        Select a message
      </div>
    )
  }
  // key: reset tab + raw source when another message is selected
  return <MessageView key={message.id} message={message} onDelete={onDelete} />
}

function MessageView({ message, onDelete }: Props & { message: Message }) {
  const tabs = (['html', 'text', 'raw'] as const).filter((t) =>
    t === 'html'
      ? Boolean(message.html)
      : t === 'text'
        ? Boolean(message.body) || !message.html
        : message.channel === 'email',
  )
  const [tab, setTab] = useState<Tab>(tabs[0])
  const [raw, setRaw] = useState<string | null>(null)

  useEffect(() => {
    if (tab !== 'raw' || raw !== null) return
    api.raw(message.id).then(setRaw, () => setRaw('(raw source not available)'))
  }, [tab, raw, message.id])

  const cc = typeof message.meta?.cc === 'string' ? message.meta.cc : null
  const smppLogin = typeof message.meta?.systemId === 'string' ? message.meta.systemId : null
  const smtpLogin = typeof message.meta?.smtpUser === 'string' ? message.meta.smtpUser : null
  const attachments = Array.isArray(message.meta?.attachments)
    ? (message.meta.attachments as AttachmentInfo[])
    : []

  return (
    <article className="flex h-full flex-col overflow-hidden">
      <header
        className={`shrink-0 border-b border-line bg-panel px-6 pt-5 ${tabs.length > 1 ? '' : 'pb-5'}`}
      >
        <div className="flex items-start gap-3">
          <SenderAvatar from={message.from} channel={message.channel} size="md" />
          <h2 className="min-w-0 flex-1 pt-1.5 text-lg font-semibold leading-snug tracking-tight text-ink">
            {message.subject || message.template || `${message.channel.toUpperCase()} message`}
          </h2>
          <button
            type="button"
            onClick={() => onDelete(message.id)}
            title="Delete this message"
            aria-label="Delete this message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-mute hover:bg-danger-soft hover:text-danger"
          >
            <Trash2 size={17} strokeWidth={1.75} />
          </button>
        </div>

        <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
          <Field label="From">{message.from || '—'}</Field>
          <Field label="To">{message.to?.join(', ') || '—'}</Field>
          {cc ? <Field label="Cc">{cc}</Field> : null}
          <Field label="Received">{fullTime(message.receivedAt)}</Field>
          {smppLogin ? <Field label="SMPP login">{smppLogin}</Field> : null}
          {smtpLogin ? <Field label="SMTP login">{smtpLogin}</Field> : null}
          {message.template ? <Field label="Template">{message.template}</Field> : null}
        </dl>

        {attachments.length ? (
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="Attachments">
            {attachments.map((file, i) => (
              <li key={i}>
                <a
                  href={`/messages/${message.id}/attachments/${i}`}
                  download={file.filename}
                  title={`${file.filename} (${file.contentType})`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-1 text-xs text-ink hover:border-accent hover:text-accent"
                >
                  <Paperclip size={13} strokeWidth={1.75} />
                  <span className="max-w-56 truncate">{file.filename}</span>
                  <span className="text-mute">{fileSize(file.size)}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : null}

        {tabs.length > 1 ? (
          <div className="mt-4 flex items-end gap-1" role="tablist">
            {tabs.map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-3 pb-2 text-sm font-medium ${
                  tab === t
                    ? 'border-accent text-accent'
                    : 'border-transparent text-mute hover:text-ink'
                }`}
              >
                {TAB_LABEL[t]}
              </button>
            ))}
            {tab === 'raw' ? (
              <a
                href={`/messages/${message.id}/raw`}
                download={`${message.id}.eml`}
                className="mb-1.5 ml-auto inline-flex items-center gap-1 text-xs text-mute hover:text-accent"
              >
                <Download size={14} strokeWidth={1.75} />
                .eml
              </a>
            ) : null}
          </div>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-paper">
        {tab === 'html' && message.html ? (
          // Untrusted mail: no scripts, no same-origin access to the inbox API.
          <iframe
            title="Email HTML"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            srcDoc={withBaseTarget(message.html)}
            className="h-full w-full border-0 bg-white"
          />
        ) : null}
        {tab === 'text' ? (
          <pre className="whitespace-pre-wrap px-6 py-5 font-sans text-[15px] leading-relaxed text-ink">
            {message.body || '(empty body)'}
          </pre>
        ) : null}
        {tab === 'raw' ? (
          <pre className="whitespace-pre-wrap break-all px-6 py-5 font-mono text-xs leading-relaxed text-ink">
            {raw ?? 'Loading…'}
          </pre>
        ) : null}
        {message.params && tab !== 'raw' ? (
          <pre className="mx-6 mb-5 overflow-x-auto rounded-lg border border-line bg-panel p-3 font-mono text-xs text-mute">
            {JSON.stringify(message.params, null, 2)}
          </pre>
        ) : null}
      </div>
    </article>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-mute">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </>
  )
}
