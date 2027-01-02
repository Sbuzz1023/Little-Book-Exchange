'use client'
import { useState } from 'react'

type Result = { ok: boolean; error?: string }

// Runs one admin action at a time, holding its error until the next try.
export function useAdminAction(onDone: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<Result>, then?: () => void) {
    setBusy(true)
    setError(null)
    try {
      const result = await action()
      if (!result.ok) {
        setError(result.error ?? 'Something went wrong.')
        return
      }
      then?.()
      onDone()
    } catch {
      setError('Something went wrong.')
    } finally {
      setBusy(false)
    }
  }

  return { busy, error, setError, run }
}
