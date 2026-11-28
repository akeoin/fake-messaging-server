import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

const MIN = 260
const MAX = 560
const DEFAULT = 340
const STORAGE_KEY = 'tingg.inbox.split'

type Props = {
  left: ReactNode
  right: ReactNode
}

export function SplitPane({ left, right }: Props) {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(saved) && saved >= MIN && saved <= MAX ? saved : DEFAULT
  })
  const drag = useRef<{ startX: number; startW: number } | null>(null)

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault()
      drag.current = { startX: e.clientX, startW: width }
      e.currentTarget.setPointerCapture(e.pointerId)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
    },
    [width],
  )

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    const next = Math.min(MAX, Math.max(MIN, drag.current.startW + (e.clientX - drag.current.startX)))
    setWidth(next)
  }, [])

  const endDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    drag.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* already released */
    }
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }, [])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, String(width))
  }, [width])

  return (
    <div className="flex min-h-0 flex-1">
      <div
        className="flex min-h-0 min-w-0 flex-col border-r border-line bg-panel max-md:!w-full md:shrink-0"
        style={{ width }}
      >
        {left}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={Math.round(width)}
        aria-valuemin={MIN}
        aria-valuemax={MAX}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setWidth((w) => Math.max(MIN, w - 16))
          if (e.key === 'ArrowRight') setWidth((w) => Math.min(MAX, w + 16))
        }}
        className="group relative hidden w-1.5 shrink-0 cursor-col-resize touch-none md:block"
        title="Drag to resize"
      >
        <span className="absolute inset-y-0 -left-1 -right-1" />
        <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line transition-colors group-hover:bg-accent group-active:bg-accent" />
        <span className="absolute top-1/2 left-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-line opacity-0 transition-opacity group-hover:bg-accent group-hover:opacity-100 group-focus-visible:opacity-100" />
      </div>

      <div className="hidden min-h-0 min-w-0 flex-1 flex-col bg-paper md:flex">{right}</div>
    </div>
  )
}
