'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import './safety.css'

// Rendered at the end of <body>, so it sits above whatever opened it.
export default function SafetyDialog({ title, onClose, children }: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null
    dialogRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    document.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      opener?.focus()
    }
  }, [])

  return createPortal(
    <div className="home-v2 safety-backdrop" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="safety-dialog" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={dialogRef}>
        <h2 className="safety-title">{title}</h2>
        {children}
      </div>
    </div>,
    document.body
  )
}
