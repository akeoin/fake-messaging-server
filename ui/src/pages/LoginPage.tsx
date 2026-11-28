import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ThemeToggle } from '../components/ThemeToggle'
import { TinggMark } from '../components/TinggMark'
import { api } from '../lib/api'

export function LoginPage() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await api.login(code.replace(/\s/g, ''))
      navigate('/', { replace: true })
    } catch {
      setError('Wrong code')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="surface-glow flex min-h-full flex-col">
      <header className="flex justify-end p-4">
        <ThemeToggle />
      </header>

      <main className="flex flex-1 items-center justify-center px-4 pb-8">
        <form
          onSubmit={onSubmit}
          className="w-full max-w-md rounded-2xl border border-line bg-panel/95 p-8 shadow-panel backdrop-blur"
        >
          <div className="flex flex-col items-center text-center">
            <TinggMark className="h-14 text-ink" />
          </div>

          <input
            id="pin"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            className="field-input mt-8 w-full rounded-xl px-4 py-3.5 text-center font-sans text-2xl font-semibold tracking-[0.4em] tabular-nums"
            placeholder="······"
            aria-label="Authenticator code"
          />

          {error ? (
            <p className="mt-3 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={busy || code.length !== 6}
            className="btn-primary mt-6 w-full rounded-xl px-4 py-3 text-sm font-semibold"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </main>

      <footer className="px-4 pb-6 text-center text-xs text-mute">
        Fake Message Server. Privay at your risk 😛
      </footer>
    </div>
  )
}
