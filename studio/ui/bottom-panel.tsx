import { useEffect, useRef, useState, type ReactNode } from 'react'

export function BottomPanel({ children }: { children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef({ y: 0, height: 0 })
  const [height, setHeight] = useState(320)
  const [limit, setLimit] = useState(600)
  const min = Math.min(limit, 132)
  const size = Math.max(min, Math.min(height, limit))

  useEffect(() => {
    const parent = panel.current?.parentElement
    if (!parent) return
    const observer = new ResizeObserver(() => {
      if (parent.clientHeight) setLimit(Math.floor(parent.clientHeight * 0.8))
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [])

  return <div className="bottom-panel" ref={panel} style={{ height: size }}>
    <div className="resize-handle" role="separator" aria-label="Resize bottom panel" aria-orientation="horizontal"
      aria-valuemin={min} aria-valuemax={limit} aria-valuenow={size} tabIndex={0}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { y: event.clientY, height: size }
      }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          setHeight(Math.min(limit, Math.max(min, drag.current.height + drag.current.y - event.clientY)))
        }
      }}
      onKeyDown={event => {
        const target = { ArrowUp: size + 24, ArrowDown: size - 24, Home: min, End: limit }[event.key]
        if (target !== undefined) {
          event.preventDefault()
          setHeight(Math.min(limit, Math.max(min, target)))
        }
      }} />
    {children}
  </div>
}
