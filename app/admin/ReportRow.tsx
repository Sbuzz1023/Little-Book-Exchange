'use client'
import { useState } from 'react'
import { changeReportResult, closeReport, takeDownListing } from '@/lib/actions/adminSafety'
import { adminDeleteReview } from '@/lib/actions/reviews'
import { DELETED_USER } from '@/lib/displayName'
import { REPORT_REASONS, REPORT_STATUS, type AdminReport } from '@/lib/reports/types'
import { AdminButton } from './AdminButton'
import ChatViewer from './ChatViewer'
import SuspendButton from './SuspendButton'
import { useAdminAction } from './useAdminAction'

export function reportHeadline(r: AdminReport): string {
  return `${r.reporterName} reported ${r.reportedName} (${r.kind})`
}

// The content as it was when reported; it may have changed or gone since.
function SavedCopy({ report: { kind, snapshot: s, reporterName, reportedName } }: { report: AdminReport }) {
  if (kind === 'member') return null
  return (
    <div className="mt-2 rounded-xl p-3 font-semibold text-[13px] max-h-[260px] overflow-y-auto" style={{ background: '#f8fafc', color: '#334155', overflowWrap: 'anywhere' }}>
      <p className="text-[11px] font-extrabold uppercase tracking-wide mb-1" style={{ color: '#94a3b8' }}>Saved when reported</p>
      {kind === 'chat' && ((s.messages ?? []).length === 0 ? <p>No typed messages.</p> : s.messages!.map((m, i) => (
        <p key={i} title={new Date(m.at).toLocaleString()}><b>{m.sender === 'reporter' ? reporterName : reportedName}:</b> {m.body}</p>
      )))}
      {kind === 'listing' && (
        <>
          <p><b>{s.bundle_name || s.title}</b> by {s.author}</p>
          {s.description && <p>{s.description}</p>}
          <div className="flex gap-2 mt-2">
            {(s.photos ?? []).map(src => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={src} src={src} alt="Listing photo" style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10 }} />
            ))}
          </div>
        </>
      )}
      {kind === 'review' && <p>{s.rating} of 5 stars: {s.text || 'no text'}</p>}
    </div>
  )
}

export default function ReportRow({ report: r, onChanged, onOpenChat }: {
  report: AdminReport
  onChanged: () => void
  onOpenChat: (userId: string) => void
}) {
  const { busy, error, run } = useAdminAction(onChanged)
  const [done, setDone] = useState<string | null>(null)
  const open = r.status === 'open'
  const canReach = (id: string | null, name: string): id is string => !!id && name !== DELETED_USER

  function takeDown() {
    if (!window.confirm(`Take down this listing by ${r.reportedName}? Any request for it is cancelled, and they get a message from support.`)) return
    run(() => takeDownListing(r.targetId), () => setDone('Listing taken down.'))
  }

  function deleteReview() {
    if (!window.confirm(`Delete this review by ${r.reportedName}? This can't be undone.`)) return
    run(() => adminDeleteReview(r.targetId), () => setDone('Review deleted.'))
  }

  return (
    <div style={{ background: '#fff', border: '2px solid #fecdd3', borderRadius: 16, padding: 16 }}>
      <p className="font-black text-[14px]">{reportHeadline(r)}</p>
      <p className="font-semibold text-[12px]" style={{ color: '#64748b' }}>
        <b>{REPORT_REASONS[r.reason]}</b> · {new Date(r.createdAt).toLocaleString()} ·{' '}
        <span style={{ color: open ? '#dc2626' : '#059669' }}>{REPORT_STATUS[r.status]}</span>
        {r.reportedSuspended && <span style={{ color: '#dc2626' }}> · {r.reportedName}: Suspended</span>}
      </p>
      {r.note && <p className="font-semibold text-[13px] mt-2" style={{ color: '#444', overflowWrap: 'anywhere' }}>{r.note}</p>}
      <SavedCopy report={r} />
      {r.kind === 'chat' && <ChatViewer conversationId={r.targetId} names={{ [r.reporterId ?? '']: r.reporterName, [r.reportedId ?? '']: r.reportedName }} />}
      {done && <p role="status" className="font-bold text-[12px] mt-2" style={{ color: '#059669' }}>{done}</p>}
      {error && <p className="font-bold text-[12px] mt-2" style={{ color: '#e11d48' }}>{error}</p>}
      <div className="flex flex-wrap gap-2 mt-3">
        {open && r.kind === 'listing' && !done && <AdminButton color="#dc2626" disabled={busy} onClick={takeDown}>Take down listing</AdminButton>}
        {open && r.kind === 'review' && !done && <AdminButton color="#dc2626" disabled={busy} onClick={deleteReview}>Delete review</AdminButton>}
        {open && !r.reportedSuspended && canReach(r.reportedId, r.reportedName) && (
          <SuspendButton userId={r.reportedId} name={r.reportedName} suspended={false} onChanged={onChanged} />
        )}
        {canReach(r.reporterId, r.reporterName) && <AdminButton color="#0ea5e9" onClick={() => onOpenChat(r.reporterId!)}>💬 Message reporter</AdminButton>}
        {canReach(r.reportedId, r.reportedName) && <AdminButton color="#0ea5e9" onClick={() => onOpenChat(r.reportedId!)}>💬 Message reported member</AdminButton>}
        {!open && (
          <AdminButton color="#64748b" disabled={busy} onClick={() => run(() => changeReportResult(r.id, r.status === 'actioned' ? 'dismissed' : 'actioned'))}>
            {r.status === 'actioned' ? 'Change to dismissed' : 'Change to action taken'}
          </AdminButton>
        )}
        {open && (
          <>
            <AdminButton color="#059669" disabled={busy} onClick={() => run(() => closeReport(r.id, 'actioned'))}>Close: action taken</AdminButton>
            <AdminButton color="#64748b" disabled={busy} onClick={() => run(() => closeReport(r.id, 'dismissed'))}>Dismiss</AdminButton>
          </>
        )}
      </div>
    </div>
  )
}
