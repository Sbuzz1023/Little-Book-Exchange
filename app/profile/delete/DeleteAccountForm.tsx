'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'

// What account_deletion_summary() returns (supabase/schema.sql).
export type DeletionSummary = {
  blocker: null | 'open_dispute' | 'admin'
  dispute_title: string | null
  credits: number
  cancelling: number
  completing: number
  books: number
}

function consequences({ credits, cancelling, completing, books }: DeletionSummary): string[] {
  const lines: string[] = []
  if (credits > 0) lines.push(`You'll lose your ${credits} credit${credits === 1 ? '' : 's'}. Credits can't be refunded.`)
  if (cancelling > 0) lines.push(cancelling === 1
    ? '1 unfinished exchange will be cancelled, and the other member told.'
    : `${cancelling} unfinished exchanges will be cancelled, and the other members told.`)
  if (completing > 0) lines.push(completing === 1
    ? '1 exchange will be completed, because the book has already been picked up.'
    : `${completing} exchanges will be completed, because the books have already been picked up.`)
  if (books > 0) lines.push(`${books} book${books === 1 ? '' : 's'} will be taken down.`)
  lines.push("Your name, contact details and photos will be erased. Messages you've sent stay with the people you sent them to, under \"Deleted user\".")
  lines.push("This can't be undone.")
  return lines
}

// A full page load, so the nav and every cached page forget the old session.
function leave() {
  window.location.assign('/auth/signout?account_deleted=1')
}

export default function DeleteAccountForm({ summary, isDemo, deleteAction, supportAction, onDeleted = leave }: {
  summary: DeletionSummary
  isDemo: boolean
  deleteAction: (formData: FormData) => Promise<{ ok: boolean; error?: string }>
  supportAction: () => Promise<void>
  onDeleted?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inFlight = useRef(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (isDemo || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await deleteAction(new FormData(e.currentTarget))
      if (result.ok) {
        onDeleted() // stays busy while the next page loads
        return
      }
      setError(result.error ?? 'Something went wrong and your account was not deleted. Please try again.')
    } catch {
      // The request may have reached the server before the connection failed.
      setError("We lost the connection, so we can't tell if your account was deleted. Refresh this page to check.")
    }
    inFlight.current = false
    setBusy(false)
  }

  if (summary.blocker === 'admin') {
    return <p className="da-note">Admin accounts can&apos;t be deleted here.</p>
  }

  if (summary.blocker === 'open_dispute') {
    return (
      <>
        <p className="da-note">
          You have an open dispute about <strong>{summary.dispute_title ?? 'a book'}</strong>. We need to settle it before your account can be deleted.
        </p>
        <div className="da-actions">
          <form action={supportAction}>
            <button type="submit" className="btn btn-primary">Message support</button>
          </form>
          <Link href="/profile?tab=account" className="btn btn-outline">Back to my profile</Link>
        </div>
      </>
    )
  }

  return (
    <>
      <p className="da-lead">Here&apos;s what will happen:</p>
      <ul className="da-list">
        {consequences(summary).map(line => <li key={line}>{line}</li>)}
      </ul>
      <form onSubmit={submit}>
        <label htmlFor="delete-password" className="da-label">Enter your password to confirm</label>
        <input id="delete-password" name="password" type="password" autoComplete="current-password" required className="da-input" />
        {error && <p role="alert" className="da-error">{error}</p>}
        <div className="da-actions">
          <button type="submit" disabled={busy} className="btn da-delete">{busy ? 'Deleting…' : 'Delete my account'}</button>
          <Link href="/profile?tab=account" className="btn btn-outline">Keep my account</Link>
        </div>
      </form>
    </>
  )
}
