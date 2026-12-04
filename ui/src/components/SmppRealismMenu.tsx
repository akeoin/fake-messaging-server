import { Gauge } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, type SmppSettings } from '../lib/api'

/** Header menu for SMPP realism. The setting is server-wide, so it changes Tingg for everyone. */
export function SmppRealismMenu() {
  const [saved, setSaved] = useState<SmppSettings | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [maxTps, setMaxTps] = useState('0')
  const [numbers, setNumbers] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const menu = useRef<HTMLDetailsElement>(null)

  const show = (s: SmppSettings) => {
    setSaved(s)
    setEnabled(s.enabled)
    setMaxTps(String(s.maxTps))
    setNumbers(s.undeliverable.join('\n'))
  }

  const load = () => {
    setError('')
    api.smppSettings().then(show, () => setError('Could not load the SMPP settings'))
  }

  useEffect(load, [])

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      show(
        await api.saveSmppSettings({
          enabled,
          maxTps: Number(maxTps),
          undeliverable: numbers.split(/[\s,]+/).filter(Boolean),
        }),
      )
      menu.current?.removeAttribute('open')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <details
      ref={menu}
      className="relative"
      // Re-read on open: someone else may have changed it.
      onToggle={(e) => (e.currentTarget.open ? load() : undefined)}
    >
      <summary
        className={`inline-flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-paper ${
          saved?.enabled ? 'text-secondary' : 'text-mute hover:text-ink'
        }`}
        title="SMPP realism: answer like a real SMSC"
      >
        <Gauge size={16} strokeWidth={1.75} />
        {saved?.enabled ? 'SMPP realism on' : 'SMPP'}
      </summary>
      <div className="absolute right-0 z-20 mt-1 w-80 space-y-3 rounded-md border border-line bg-panel p-3 text-[13px] text-ink shadow-lg">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <span className="font-medium">Answer like a real SMSC</span>
            <span className="block text-xs text-mute">
              Rejects bad numbers, long sender IDs and SMS over one part; sends delivery receipts
              when asked.
            </span>
          </span>
        </label>
        <label className="block">
          <span className="text-xs text-mute">Max submits per second per login (0 = no limit)</span>
          <input
            type="number"
            min={0}
            max={10000}
            step={1}
            value={maxTps}
            onChange={(e) => setMaxTps(e.target.value)}
            disabled={!enabled}
            className="field-input mt-1 h-8 w-full rounded-md px-2"
          />
        </label>
        <label className="block">
          <span className="text-xs text-mute">Undeliverable numbers (receipt says UNDELIV)</span>
          <textarea
            value={numbers}
            onChange={(e) => setNumbers(e.target.value)}
            disabled={!enabled}
            rows={3}
            placeholder="254700000001"
            className="field-input mt-1 w-full rounded-md px-2 py-1 font-mono text-xs"
          />
        </label>
        <p className="text-xs text-mute">
          Applies to everyone using this Tingg until it restarts.
        </p>
        {error ? <p className="text-xs text-danger">{error}</p> : null}
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex h-8 items-center rounded-md bg-secondary px-3 text-[13px] font-medium text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </details>
  )
}
