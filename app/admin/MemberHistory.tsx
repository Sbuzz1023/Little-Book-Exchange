'use client'
import { useEffect, useState } from 'react'
import { getMemberHistory, type MemberHistoryData } from '@/lib/actions/adminSafety'
import { DELETED_USER } from '@/lib/displayName'

const REASON: Record<string, string> = {
  purchase_spent: 'Bought a book',
  sale_earned: 'Sold a book',
  onboarding_bonus: 'Welcome bonus',
  admin_adjustment: 'Changed by an admin',
  account_deleted: 'Account deleted',
}
const STATUS: Record<string, string> = {
  requested: 'Waiting on seller', confirmed: 'Waiting for pickup', completed: 'Completed', declined: 'Declined', cancelled: 'Cancelled',
}
const day = (iso: string) => new Date(iso).toLocaleDateString()
const box = { className: 'rounded-xl px-3 py-2 max-h-[220px] overflow-y-auto font-semibold text-[12px]', style: { background: '#f8fafc', color: '#475569' } }
const empty = { className: 'font-bold text-[13px]', style: { color: '#64748b' } }

// refreshOn: reload when this changes, such as after a dispute is settled.
export default function MemberHistory({ userId, refreshOn }: { userId: string; refreshOn: unknown }) {
  const [history, setHistory] = useState<MemberHistoryData | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let gone = false
    setFailed(false)
    getMemberHistory(userId).catch(() => null).then(r => {
      if (gone) return
      if (r?.ok && r.history) setHistory(r.history)
      else setFailed(true)
    })
    return () => { gone = true }
  }, [userId, refreshOn])

  if (failed) return <p role="alert" className="font-bold text-[13px] mb-5" style={{ color: '#e11d48' }}>Could not load history. Close this card and try again.</p>
  if (!history) return <p {...empty} className="font-bold text-[13px] mb-5">Loading history...</p>
  return (
    <>
      <div className="mb-5">
        <h3 className="font-black text-[14px] text-[#1e293b] mb-2">🪙 Credit history</h3>
        {history.credits.length === 0 ? <p {...empty}>No credit changes yet.</p> : (
          <ul data-testid="credit-history" {...box}>
            {history.credits.map(c => (
              <li key={c.id} className="py-1">
                <b style={{ color: c.amount < 0 ? '#dc2626' : '#047857' }}>{c.amount > 0 ? `+${c.amount}` : c.amount}</b>
                {` · ${day(c.created_at)} · ${REASON[c.reason] ?? c.reason}${c.title ? `: ${c.title}` : ''}`}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="mb-5">
        <h3 className="font-black text-[14px] text-[#1e293b] mb-2">🤝 Exchanges</h3>
        {history.exchanges.length === 0 ? <p {...empty}>No exchanges yet.</p> : (
          <ul data-testid="exchange-history" {...box}>
            {history.exchanges.map(e => (
              <li key={e.id} className="py-1">
                <b>{e.title ?? 'Removed book'}</b>
                {` · ${day(e.at)} · ${e.role === 'seller' ? 'Selling to' : 'Buying from'} ${e.other ?? DELETED_USER} · ${STATUS[e.status] ?? e.status}`}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}
