'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { unblockMember } from '@/lib/actions/safety'
import '@/components/safety.css'

export type BlockedMember = { id: string; name: string }

export function UnblockButton({ memberId, label, ariaLabel, onError }: {
  memberId: string
  label: string
  ariaLabel?: string
  onError: (message: string | null) => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function unblock() {
    setBusy(true)
    onError(null)
    const result = await unblockMember(memberId).catch(() => null)
    if (result?.ok) router.refresh()
    else onError(result?.error ?? 'Could not unblock this member. Please try again.')
    setBusy(false)
  }

  return (
    <button type="button" className="safety-link" aria-label={ariaLabel} disabled={busy} onClick={unblock}>
      {busy ? 'Unblocking…' : label}
    </button>
  )
}

export default function BlockedMembers({ members }: { members: BlockedMember[] }) {
  const [error, setError] = useState<string | null>(null)
  if (members.length === 0) return null
  return (
    <section className="safety-blocked" aria-labelledby="blocked-members">
      <h3 id="blocked-members">Blocked members</h3>
      <ul>
        {members.map(m => (
          <li key={m.id}>
            {m.name}
            <UnblockButton memberId={m.id} label="Unblock" ariaLabel={`Unblock ${m.name}`} onError={setError} />
          </li>
        ))}
      </ul>
      {error && <p role="alert" style={{ marginTop: 8, fontWeight: 800, color: '#B5462F' }}>{error}</p>}
    </section>
  )
}
