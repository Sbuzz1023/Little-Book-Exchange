'use client'
import { setSuspended } from '@/lib/actions/adminSafety'
import { useAdminAction } from './useAdminAction'
import { AdminButton } from './AdminButton'

export default function SuspendButton({ userId, name, suspended, onChanged }: {
  userId: string
  name: string
  suspended: boolean
  onChanged: () => void
}) {
  const { busy, error, setError, run } = useAdminAction(onChanged)

  function suspend() {
    const reason = window.prompt(
      `Suspend ${name}? Their listings will be hidden, requests cancelled, and confirmed exchanges will become disputes for you to settle.\n\nReason (only admins see this):`
    )
    if (reason === null) return
    if (!reason.trim()) return setError('Please give a reason.')
    run(() => setSuspended(userId, true, reason.trim()))
  }

  function lift() {
    if (!window.confirm(`Lift the suspension on ${name}? Their listings come back as they were. Cancelled exchanges stay cancelled.`)) return
    run(() => setSuspended(userId, false, undefined))
  }

  return (
    <>
      {suspended
        ? <AdminButton color="#059669" disabled={busy} onClick={lift}>Lift suspension</AdminButton>
        : <AdminButton color="#dc2626" disabled={busy} onClick={suspend}>Suspend member</AdminButton>}
      {error && <p className="font-bold text-[12px] w-full" style={{ color: '#e11d48' }}>{error}</p>}
    </>
  )
}
