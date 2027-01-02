'use client'

import { useState } from 'react'
import Link from 'next/link'
import { blockMember, reportContent } from '@/lib/actions/safety'
import { REPORT_REASONS, type ReportKind, type ReportReason } from '@/lib/reports/types'
import SafetyDialog from './SafetyDialog'
import { BlockConsequences, useBlockPreview } from './BlockDialog'

const FAILED = 'Could not send your report. Please try again.'

export default function ReportDialog({ kind, targetId, memberId, memberName, canBlock, disputeHref, onClose, onBlocked }: {
  kind: ReportKind
  targetId: string
  memberId: string
  memberName: string
  canBlock: boolean
  disputeHref?: string
  onClose: () => void
  onBlocked: () => void
}) {
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState('')
  const [alsoBlock, setAlsoBlock] = useState(false)
  const preview = useBlockPreview(memberId, alsoBlock)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!reason) return setError('Please choose a reason.')
    if (reason === 'other' && !note.trim()) return setError('Please tell us what happened.')
    setBusy(true)
    setError(null)
    try {
      const result = await reportContent({ kind, targetId, reason, note: note.trim() })
      if (!result.ok) return setError(result.error ?? FAILED)
      setSent(true)
      if (alsoBlock) {
        const block = await blockMember(memberId).catch(() => null)
        if (block?.ok) setBlocked(true)
        else setError(block?.error ?? 'Could not block this member. Please try again.')
      }
    } catch {
      setError(FAILED)
    } finally {
      setBusy(false)
    }
  }

  const finish = blocked ? onBlocked : onClose

  if (sent) {
    return (
      <SafetyDialog title="Report sent" onClose={finish}>
        <p>Thanks. We&apos;ll take a look. They won&apos;t be told who reported them.</p>
        {blocked && <p className="safety-hint">You also blocked {memberName}.</p>}
        {error && <p className="safety-error" role="alert">{error}</p>}
        <div className="safety-actions">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={finish}>Done</button>
        </div>
      </SafetyDialog>
    )
  }

  return (
    <SafetyDialog title={`Report ${kind === 'member' ? memberName : `this ${kind}`}`} onClose={onClose}>
      <form onSubmit={send}>
        <fieldset className="safety-reasons">
          <legend>What&apos;s wrong?</legend>
          {(Object.keys(REPORT_REASONS) as ReportReason[]).map(r => (
            <label key={r} className="safety-choice">
              <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} />{REPORT_REASONS[r]}
            </label>
          ))}
        </fieldset>
        <label className="safety-note-label">
          {reason === 'other' ? 'Anything else we should know?' : 'Anything else we should know? (optional)'}
          <textarea className="safety-note" value={note} maxLength={1000} onChange={e => setNote(e.target.value)} />
        </label>
        {canBlock && (
          <label className="safety-choice">
            <input type="checkbox" checked={alsoBlock} onChange={e => setAlsoBlock(e.target.checked)} />Also block {memberName}
          </label>
        )}
        {alsoBlock && <BlockConsequences preview={preview} />}
        {disputeHref && (
          <p className="safety-hint">
            A report doesn&apos;t pause an exchange. If your book or credits are at risk, <Link href={disputeHref}>open a dispute</Link> too.
          </p>
        )}
        {error && <p className="safety-error" role="alert">{error}</p>}
        <div className="safety-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || (alsoBlock && preview === undefined)}>{busy ? 'Sending…' : 'Send report'}</button>
          <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </SafetyDialog>
  )
}
