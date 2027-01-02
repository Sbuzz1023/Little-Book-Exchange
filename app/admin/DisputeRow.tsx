'use client'
import { useState } from 'react'
import { settleDispute, setDisputeCounts, setDisputeFault } from '@/lib/actions/adminSafety'
import { DELETED_USER } from '@/lib/displayName'
import type { DisputeOutcome, EnrichedDispute } from '@/lib/disputeEnrichment'
import { AdminButton } from './AdminButton'
import type { Fault } from '@/lib/faults'
import ChatViewer from './ChatViewer'
import FaultPicker from './FaultPicker'
import { useAdminAction } from './useAdminAction'

const OUTCOME: Record<DisputeOutcome, string> = {
  completed: 'Completed: seller paid',
  cancelled: 'Cancelled: credits released',
  dismissed: 'Dismissed',
  closed: 'Closed',
}

// Disputes settled before outcomes existed keep their old label.
function statusLabel(d: EnrichedDispute): string {
  if (d.status === 'open') return 'Open'
  if (d.outcome) return OUTCOME[d.outcome]
  return d.status === 'resolved' ? 'Resolved' : 'Unresolved'
}

function pickupLine(d: EnrichedDispute): string {
  const side = (name: string, role: string, at: string | null) =>
    `${name} (${role}) ${at ? new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : 'not marked'}`
  return `Picked up: ${side(d.buyerName, 'buyer', d.buyerPickedUpAt)} · ${side(d.sellerName, 'seller', d.sellerPickedUpAt)}`
}

export default function DisputeRow({
  dispute: d,
  context,
  cardUserId,
  onChanged,
  onOpenChat,
}: {
  dispute: EnrichedDispute
  context: 'admin-tab' | 'user-card'
  cardUserId?: string
  onChanged: () => void
  onOpenChat?: (userId: string) => void
}) {
  const { busy, error, setError, run } = useAdminAction(onChanged)
  // What's picked but not saved yet; null falls back to what is saved.
  const [draft, setDraft] = useState<{ fault: Fault | null; note: string } | null>(null)
  const { fault, note } = draft ?? { fault: d.fault, note: d.faultNote }
  const [saved, setSaved] = useState(false)
  const changed = fault !== d.fault || note.trim() !== d.faultNote
  const edit = (change: { fault?: Fault; note?: string }) => { setError(null); setSaved(false); setDraft({ fault, note, ...change }) }
  const credits = `${d.bookCount} credit${d.bookCount === 1 ? '' : 's'}`
  // Credits are only undecided while the exchange is confirmed.
  const live = d.exchangeStatus === 'confirmed'

  function settle(outcome: DisputeOutcome, question: string) {
    // A dismissed dispute means nothing was wrong, unless they say otherwise.
    const blamed = fault ?? (outcome === 'dismissed' ? 'none' : null)
    if (!blamed) { setError('Choose who was at fault first.'); return }
    const who = { buyer: d.buyerName, seller: d.sellerName, both: 'both', none: 'no one' }[blamed]
    if (!window.confirm(`${question}\n\nAt fault: ${who}.`)) return
    run(() => settleDispute(d.id, outcome, blamed, note), () => setDraft(null))
  }

  const framing = d.source === 'block' ? `Blocked during exchange · ${d.reporterName} blocked ${d.otherPartyName}`
    : d.source === 'suspend' ? `Member suspended · ${d.otherPartyName}`
    : context === 'admin-tab' ? `Reported by ${d.reporterName} against ${d.otherPartyName}`
    : d.reporterId === cardUserId ? 'Filed by this user' : 'Filed against this user'

  const statusColor = d.status === 'open' ? '#dc2626' : d.status === 'unresolved' ? '#f59e0b' : '#059669'

  return (
    <div style={{ background: '#fff', border: '2px solid #fecdd3', borderRadius: 16, padding: 16 }}>
      <p className="font-black text-[14px]">{d.bookTitle}</p>
      <p className="font-semibold text-[12px]" style={{ color: '#64748b' }}>
        {framing} · Filed {new Date(d.createdAt).toLocaleDateString()} ·{' '}
        <span style={{ color: statusColor }}>{statusLabel(d)}</span>
      </p>
      <p className="font-semibold text-[12px]" style={{ color: '#64748b' }}>{credits} · {pickupLine(d)}</p>
      <p className="font-semibold text-[13px] mt-2" style={{ color: '#444' }}>{d.message}</p>
      {d.status === 'open' && live && d.stuckBecause.length > 0 && (
        <p className="font-bold text-[12px] mt-2" style={{ color: '#b45309' }}>
          They can&apos;t finish this exchange: {d.stuckBecause.join(' · ')}
        </p>
      )}
      <ChatViewer conversationId={d.conversationId} names={{ [d.buyerId ?? '']: d.buyerName, [d.sellerId ?? '']: d.sellerName }} />
      <FaultPicker buyerName={d.buyerName} sellerName={d.sellerName} fault={fault} note={note} disabled={busy}
        onFault={f => edit({ fault: f })} onNote={n => edit({ note: n })} />
      {d.status === 'open' ? (
        <p className="font-semibold text-[12px] mt-2" style={{ color: '#475569' }}>This is saved when you settle the dispute below.</p>
      ) : (
        <div className="flex items-center gap-3 mt-2">
          <AdminButton color="#059669" disabled={busy || !fault || !changed}
            onClick={() => { if (fault) run(() => setDisputeFault(d.id, fault, note), () => setSaved(true)) }}>
            Save fault
          </AdminButton>
          {saved && <span role="status" className="font-bold text-[12px]" style={{ color: '#047857' }}>Saved.</span>}
        </div>
      )}
      {error && <p role="alert" className="font-bold text-[12px] mt-2" style={{ color: '#e11d48' }}>{error}</p>}
      {d.status !== 'open' && d.outcome !== 'dismissed' && (
        <label className="flex items-center gap-2 mt-3 font-bold text-[12px]" style={{ color: '#475569', cursor: 'pointer' }}>
          <input type="checkbox" checked={!d.counts} disabled={busy} onChange={() => run(() => setDisputeCounts(d.id, !d.counts))} />
          Don&apos;t count this as a complaint
        </label>
      )}
      <div className="flex flex-wrap gap-2 mt-3">
        {d.status === 'open' && live && (
          <>
            <AdminButton color="#059669" disabled={busy}
              onClick={() => settle('completed', `Pay ${d.sellerName} ${credits} from ${d.buyerName}? The exchange will be marked complete. This can't be undone.`)}>
              Complete: pay the seller
            </AdminButton>
            <AdminButton color="#dc2626" disabled={busy}
              onClick={() => settle('cancelled', `Release ${d.buyerName}'s ${credits} and cancel the exchange with ${d.sellerName}? The book goes back to ${d.sellerName}, paused. This can't be undone.`)}>
              Cancel: release the buyer&apos;s credits
            </AdminButton>
          </>
        )}
        {d.status === 'open' && !live && (
          <AdminButton color="#059669" disabled={busy}
            onClick={() => settle('closed', `Close this dispute between ${d.buyerName} and ${d.sellerName}? No credits will move.`)}>
            Close
          </AdminButton>
        )}
        {d.status === 'open' && d.canDismiss && (
          <AdminButton color="#64748b" disabled={busy}
            onClick={() => settle('dismissed', !live
              ? `Dismiss this dispute between ${d.buyerName} and ${d.sellerName}? It won't count against anyone. No credits will move.`
              : `Dismiss this dispute? The exchange between ${d.buyerName} and ${d.sellerName} for ${credits} carries on.${
                  d.buyerPickedUpAt && d.sellerPickedUpAt ? ` Both marked pickup, so it will complete and pay ${d.sellerName} ${credits}.` : ''}`)}>
            Dismiss
          </AdminButton>
        )}
        {onOpenChat && d.buyerId && d.buyerName !== DELETED_USER && (
          <AdminButton color="#0ea5e9" onClick={() => onOpenChat(d.buyerId!)}>💬 Message buyer</AdminButton>
        )}
        {onOpenChat && d.sellerId && d.sellerName !== DELETED_USER && (
          <AdminButton color="#0ea5e9" onClick={() => onOpenChat(d.sellerId!)}>💬 Message seller</AdminButton>
        )}
      </div>
    </div>
  )
}
