import { ChannelIcon, channelLabel, channelTone } from './ChannelIcon'
import type { Channel } from '../lib/api'

export function parseFrom(from: string | null) {
  if (!from) return { name: 'Unknown', detail: null as string | null }
  const angled = from.match(/^(.+?)\s*<([^>]+)>$/)
  if (angled) return { name: angled[1].trim().replace(/^"(.*)"$/, '$1'), detail: angled[2].trim() }
  if (from.includes('@')) {
    const local = from.split('@')[0] || from
    return { name: local, detail: from }
  }
  return { name: from, detail: null }
}

export function initials(name: string) {
  const parts = name.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0]![0]! + parts[1]![0]!).toUpperCase()
  return name.slice(0, 2).toUpperCase() || '?'
}

type Props = {
  from: string | null
  channel: Channel
  size?: 'sm' | 'md'
}

export function SenderAvatar({ from, channel, size = 'md' }: Props) {
  const { name } = parseFrom(from)
  const tone = channelTone(channel)
  const dim = size === 'sm' ? 'h-10 w-10 text-xs' : 'h-11 w-11 text-sm'
  const badge = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'
  const iconSize = size === 'sm' ? 10 : 12

  return (
    <span className={`relative inline-flex shrink-0 ${dim}`}>
      <span
        className={`inline-flex h-full w-full items-center justify-center rounded-full font-semibold tracking-wide text-white ${tone.avatar}`}
        aria-hidden
      >
        {initials(name)}
      </span>
      <span
        className={`absolute -right-0.5 -bottom-0.5 inline-flex ${badge} items-center justify-center rounded-full border-2 border-panel shadow-sm ${tone.badge}`}
        title={channelLabel(channel)}
      >
        <ChannelIcon channel={channel} size={iconSize} className="text-inherit" />
      </span>
    </span>
  )
}
