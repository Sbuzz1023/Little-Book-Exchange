'use client'

import { useEffect, useState } from 'react'
import { blockMember, getBlockPreview } from '@/lib/actions/safety'
import SafetyDialog from './SafetyDialog'

// What blocking does to exchanges between the two of them, if there are any.
export function BlockConsequences({ memberId }: { memberId: string }) {
  const [counts, setCounts] = useState({ requested: 0, confirmed: 0 })
  useEffect(() => {
    let gone = false
    getBlockPreview(memberId).then(c => { if (!gone) setCounts(c) }).catch(() => {})
    return () => { gone = true }
  }, [memberId])
  const { requested, confirmed } = counts
  if (!requested && !confirmed) return null
  return (
    <ul>
      {requested > 0 && <li>{`${requested} request${requested === 1 ? '' : 's'} between you will be cancelled.`}</li>}
      {confirmed > 0 && <li>{`${confirmed} confirmed exchange${confirmed === 1 ? '' : 's'} will go to our team to settle. Credits stay on hold until then.`}</li>}
    </ul>
  )
}

export default function BlockDialog({ memberId, memberName, onClose, onBlocked }: {
  memberId: string
  memberName: string
  onClose: () => void
  // After "Done": the page behind should refresh or move on.
  onBlocked: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function block() {
    setBusy(true)
    setError(null)
    try {
      const result = await blockMember(memberId)
      if (result.ok) setDone(true)
      else setError(result.error ?? 'Could not block this member. Please try again.')
    } catch {
      setError('Could not block this member. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (done) {
    return (
      <SafetyDialog title="Blocked" onClose={onBlocked}>
        <p>You blocked {memberName}. You can unblock them in your Dashboard, under Profile.</p>
        <div className="safety-actions">
          <button type="button" className="btn btn-primary" onClick={onBlocked}>Done</button>
        </div>
      </SafetyDialog>
    )
  }

  return (
    <SafetyDialog title={`Block ${memberName}?`} onClose={onClose}>
      <p>You won&apos;t be able to message each other or request each other&apos;s books, and you won&apos;t see each other&apos;s listings. We won&apos;t tell them you blocked them.</p>
      <BlockConsequences memberId={memberId} />
      {error && <p className="safety-error" role="alert">{error}</p>}
      <div className="safety-actions">
        <button type="button" className="btn safety-danger" disabled={busy} onClick={block}>{busy ? 'Blocking…' : `Block ${memberName}`}</button>
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
      </div>
    </SafetyDialog>
  )
}
