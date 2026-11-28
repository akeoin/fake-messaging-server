import { SenderAvatar, parseFrom } from './SenderAvatar'
import type { Message } from '../lib/api'

export function MessagePane({ message }: { message: Message | null }) {
  if (!message) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-mute">
        Select a message
      </div>
    )
  }

  const { name, detail } = parseFrom(message.from)
  const to = message.to?.join(', ') || '—'

  return (
    <article className="flex h-full flex-col overflow-hidden">
      <header className="shrink-0 border-b border-line bg-panel px-6 py-5">
        {message.subject ? (
          <h2 className="text-xl font-semibold tracking-tight text-ink">{message.subject}</h2>
        ) : null}

        <div className={`flex items-start gap-3 ${message.subject ? 'mt-4' : ''}`}>
          <SenderAvatar from={message.from} channel={message.channel} size="md" />

          <div className="min-w-0 flex-1 pt-0.5">
            <p className="truncate text-sm text-ink">
              <span className="font-semibold">{name}</span>
              {detail ? (
                <span className="ml-1.5 font-normal text-ink/80">&lt;{detail}&gt;</span>
              ) : null}
            </p>
            <p className="mt-1 truncate text-sm text-mute">
              <span className="font-semibold text-ink/70">To:</span> {to}
              {message.template ? (
                <>
                  <span className="mx-2 text-line">·</span>
                  <span className="font-semibold text-ink/70">Tpl:</span> {message.template}
                </>
              ) : null}
            </p>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-paper px-6 py-6">
        {message.html ? (
          <div
            className="font-serif text-[15px] leading-relaxed text-ink"
            dangerouslySetInnerHTML={{ __html: message.html }}
          />
        ) : (
          <pre className="whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-ink">
            {message.body || '(empty body)'}
          </pre>
        )}
        {message.params ? (
          <pre className="mt-6 overflow-x-auto font-sans text-xs text-mute">
            {JSON.stringify(message.params, null, 2)}
          </pre>
        ) : null}
      </div>
    </article>
  )
}
