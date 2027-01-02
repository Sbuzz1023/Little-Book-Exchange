'use client'

import { useEffect, useState } from 'react'
import { blockMember, getBlockPreview } from '@/lib/actions/safety'
import SafetyDialog from './SafetyDialog'

type Preview = { requested: number; confirmed: number }

// What blocking would do to exchanges between them: undefined while checking,
// null if it couldn't be checked. Gives up after five seconds, so a slow
// connection never stops someone from blocking.
export function useBlockPreview(memberId: string, wanted = true): Preview | null | undefined {
  const [preview, setPreview] = useState<Preview | null>()
  useEffect(() => {
    if (!wanted) return
    let over = false
    const finish = (p: Preview | null) => { if (!over) { over = true; setPreview(p) } }
    const timer = setTimeout(() => finish(null), 5000)
    getBlockPreview(memberId).then(finish, () => finish(null))
    return () => { over = true; clearTimeout(timer) }
  }, [memberId, wanted])
  return preview
}

export function BlockConsequences({ preview }: { preview: Preview | null | undefined }) {
  if (preview === undefined) return <p className="safety-hint">Checking your exchanges…</p>
  if (preview === null) {
    return <p className="safety-hint">If you have an exchange together, a request will be cancelled, and a confirmed exchange will go to our team to settle.</p>
  }
  const { requested, confirmed } = preview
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
  const preview = useBlockPreview(memberId)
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
      <BlockConsequences preview={preview} />
      {error && <p className="safety-error" role="alert">{error}</p>}
      <div className="safety-actions">
        <button type="button" className="btn safety-danger" disabled={busy || preview === undefined} onClick={block}>{busy ? 'Blocking…' : `Block ${memberName}`}</button>
        <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
      </div>
    </SafetyDialog>
  )
}
