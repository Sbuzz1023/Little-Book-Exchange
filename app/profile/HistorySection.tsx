'use client'

import { useState } from 'react'
import { StarRatingBadge, StarRatingPicker } from '@/components/StarRating'
import { thumbnailUrl } from '@/lib/listingPhotos'
import { displayName } from '@/lib/displayName'
import { cancelledMessage, type CancelReason } from '@/lib/cancelledMessage'
import ExchangeSectionHeader from './ExchangeSectionHeader'

const COVER_GRADIENTS = [
  'linear-gradient(145deg, #fde68a, #fca5a5)',
  'linear-gradient(145deg, #99f6e4, #bfdbfe)',
  'linear-gradient(145deg, #fca5a5, #fda4af)',
  'linear-gradient(145deg, #c4b5fd, #93c5fd)',
  'linear-gradient(145deg, #6ee7b7, #fde68a)',
  'linear-gradient(145deg, #fdba74, #fb7185)',
  'linear-gradient(145deg, #a5f3fc, #6ee7b7)',
  'linear-gradient(145deg, #ddd6fe, #fca5a5)',
]

function coverGradient(id: string) {
  const sum = id.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0)
  return COVER_GRADIENTS[sum % COVER_GRADIENTS.length]
}

function formatDate(iso: string | null) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })
}

export type HistoryExchange = {
  id: string
  listing_id: string
  buyer_id: string
  seller_id: string
  exchange_status: string
  completed_at: string | null
  completion_type?: string | null
  cancel_reason?: CancelReason | null
  // An admin decided the outcome of a dispute about it.
  settledByTeam?: boolean
  listings: { title: string; author: string; photo_url?: string | null; cover_url?: string | null }
  buyer: { username?: string | null; name?: string | null; deleted_at?: string | null }
  seller: { username?: string | null; name?: string | null; deleted_at?: string | null }
  buyer_hidden: boolean
  seller_hidden: boolean
  sellerRating: { average: number; count: number } | null
  reviewed: boolean
}

export default function HistorySection({
  exchanges, userId, hideExchangeHistory, submitReview, unreadConversationIds = [],
}: {
  exchanges: HistoryExchange[]
  userId: string
  hideExchangeHistory: (formData: FormData) => Promise<void>
  submitReview: (formData: FormData) => Promise<{ ok: boolean; error?: string }>
  unreadConversationIds?: string[]
}) {
  const [ratingTarget, setRatingTarget] = useState<HistoryExchange | null>(null)
  const [stars, setStars] = useState(5)
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reviewedOverride, setReviewedOverride] = useState<Record<string, boolean>>({})

  const completed = exchanges
    .filter(e => {
      if (!['completed', 'declined', 'cancelled'].includes(e.exchange_status)) return false
      if (e.seller_id === userId) return !e.seller_hidden
      if (e.buyer_id === userId) return !e.buyer_hidden
      return false
    })
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))

  function openRating(ex: HistoryExchange) {
    setRatingTarget(ex)
    setStars(5)
    setText('')
    setError(null)
  }

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault()
    if (!ratingTarget) return
    setSubmitting(true)
    setError(null)
    const formData = new FormData()
    formData.set('conversation_id', ratingTarget.id)
    formData.set('seller_id', ratingTarget.seller_id)
    formData.set('rating', String(stars))
    formData.set('text', text)
    const result = await submitReview(formData)
    setSubmitting(false)
    if (result.ok) {
      setReviewedOverride(prev => ({ ...prev, [ratingTarget.id]: true }))
      setRatingTarget(null)
    } else {
      setError(result.error ?? 'Could not submit review.')
    }
  }

  return (
    <section className="dash-xsection" aria-labelledby="exsec-history">
      <ExchangeSectionHeader id="exsec-history" title="History" count={completed.length} description="Finished exchanges" />

      {completed.length === 0 ? (
        <p className="dash-xempty">No completed exchanges yet</p>
      ) : (
        <div className="dash-xcards">
        {completed.map(ex => {
          const role = ex.seller_id === userId ? 'seller' : 'buyer'
          const other = role === 'seller' ? ex.buyer : ex.seller
          const otherName = displayName(other, 'Neighbor')
          const reviewed = ex.reviewed || !!reviewedOverride[ex.id]
          const isDeclined = ex.exchange_status === 'declined'
          const isCancelled = ex.exchange_status === 'cancelled'
          const isCompleted = ex.exchange_status === 'completed'
          const isUnread = unreadConversationIds.includes(ex.id)

          return (
            <article
              key={ex.id}
              aria-label={ex.listings?.title ?? 'Unknown'}
              data-testid={isUnread ? 'history-row-highlighted' : undefined}
              className={`dash-xcard dash-hcard flex items-center gap-3${isUnread ? ' is-attention' : ''}`}
            >
              <div className="relative shrink-0 overflow-hidden" style={{ width: 42, height: 42, borderRadius: 10, background: coverGradient(ex.listing_id) }}>
                {thumbnailUrl(ex.listings) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumbnailUrl(ex.listings)!} alt={ex.listings.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <span className="flex items-center justify-center w-full h-full text-[18px]">📚</span>
                )}
              </div>

              <div className="flex-1 min-w-0">
                {isCancelled && <p className="dash-xstatus is-cancelled">Cancelled</p>}
                <p className="font-black text-[13px] truncate">{ex.listings?.title ?? 'Unknown'}</p>
                {isCancelled ? <p className="dash-hcard-note">{cancelledMessage(role, ex.cancel_reason ?? null)}</p> : (
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-semibold text-[12px]" style={{ color: '#aaa' }}>
                    {isDeclined
                      ? (role === 'seller'
                          ? <>You declined <strong style={{ color: '#555' }}>{otherName}</strong>'s request</>
                          : <>Declined by <strong style={{ color: '#555' }}>{otherName}</strong></>)
                      : <>{role === 'seller' ? 'Sold to' : 'Bought from'} <strong style={{ color: '#555' }}>{otherName}</strong></>}
                  </p>
                  {isCompleted && role === 'buyer' && !other?.deleted_at && <StarRatingBadge rating={ex.sellerRating} sellerId={ex.seller_id} />}
                  {/* Plain text, not a tag: on this page pills are buttons. "Bought from" /
                      "Sold to" / "Declined by" already say what happened. */}
                  {isCompleted && ex.completion_type === 'auto_timeout' && (
                    <span className="dash-xstatus-inline is-waiting">· Auto-completed</span>
                  )}
                </div>
                )}
                {isCompleted && ex.settledByTeam && <p className="dash-hcard-note">Our team settled this exchange.</p>}
                <p className="font-semibold text-[11px]" style={{ color: '#ccc' }}>{formatDate(ex.completed_at)}</p>
              </div>


              {isCompleted && role === 'buyer' && (reviewed || !other?.deleted_at) && (
                reviewed ? (
                  <span className="font-bold text-[11px] shrink-0" style={{ color: '#aaa' }}>Rated</span>
                ) : (
                  <button type="button" onClick={() => openRating(ex)}
                    className="font-extrabold text-[11px] hover:opacity-80 shrink-0"
                    style={{ background: 'none', border: 'none', color: '#f97316', cursor: 'pointer', padding: 0 }}>
                    ⭐ Rate Seller
                  </button>
                )
              )}

              <form action={hideExchangeHistory} className="dash-hcard-dismiss shrink-0">
                <input type="hidden" name="conversation_id" value={ex.id} />
                <input type="hidden" name="role" value={role} />
                <button className="font-extrabold text-[11px] hover:opacity-80"
                  style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0 }}>
                  ✕
                </button>
              </form>
            </article>
          )
        })}
        </div>
      )}

      {ratingTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <form onSubmit={handleSubmitReview} style={{ background: '#fff', borderRadius: 20, padding: 24, width: 360, maxWidth: '90vw' }}>
            <h3 className="font-display text-[18px] mb-3">
              Rate {ratingTarget.seller?.name || ratingTarget.seller?.username || 'Seller'}
            </h3>
            <StarRatingPicker value={stars} onChange={setStars} />
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="Optional comment..."
              className="w-full border-2 border-gray-100 rounded-xl font-semibold text-[13px] mt-3"
              style={{ padding: 10, minHeight: 70 }}
            />
            {error && <p className="font-bold text-[12px] mt-2" style={{ color: '#dc2626' }}>{error}</p>}
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setRatingTarget(null)} className="font-extrabold text-[13px]"
                style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer' }}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className="font-extrabold text-[13px] text-white"
                style={{ background: '#f97316', padding: '9px 20px', borderRadius: 999, border: 'none', cursor: 'pointer' }}>
                {submitting ? 'Submitting...' : 'Submit Rating'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  )
}
