import { useEffect, useState, type ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { api } from '../lib/api'

export function RequireAuth({ children }: { children: ReactNode }) {
  const [state, setState] = useState<'loading' | 'ok' | 'no'>('loading')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await api.me()
        if (!cancelled) setState('ok')
      } catch {
        try {
          await api.refresh()
          await api.me()
          if (!cancelled) setState('ok')
        } catch {
          if (!cancelled) setState('no')
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (state === 'loading') {
    return (
      <div className="flex h-full items-center justify-center bg-paper text-sm text-mute">
        Loading…
      </div>
    )
  }

  if (state === 'no') return <Navigate to="/login" replace />
  return children
}
