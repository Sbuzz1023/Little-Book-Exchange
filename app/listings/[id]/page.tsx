import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import { cookies } from 'next/headers'
import Link from 'next/link'
import HeartButton from '@/components/HeartButton'
import PhotoGallery from './PhotoGallery'
import PurchaseRequestedModal from './PurchaseRequestedModal'
import { listingPhotos } from '@/lib/listingPhotos'
import ShortfallNote from './ShortfallNote'
import ScrollToPurchaseStatus from './ScrollToPurchaseStatus'
import { startConversationAction, requestBookAction } from './actions'
import { MOCK_LISTINGS, MOCK_USER_ID } from '@/lib/mock-data'
import { displayName } from '@/lib/displayName'
import { averageRating } from '@/lib/reviewAverages'
import { StarRatingBadge } from '@/components/StarRating'
import { getListingAvailability } from '@/lib/listingAvailability'
import type { ListingStatus } from '@/lib/types'
import { addTbrEntry } from '@/lib/actions/tbrEntries'
import { saveListingAndGoToWallet } from '@/lib/actions/savedListings'
import MemberActions from '@/components/MemberActions'
import { creditShortfall, withBooks, type CreditShortfall } from '@/lib/creditCheck'
import '../../home.css'
import './detail.css'

function conditionLabel(c: string) {
  if (c === 'good') return 'Good'
  if (c === 'fair') return 'Fair'
  if (c === 'well-loved') return 'Well-Loved'
  return c
}

export default async function ListingDetailPage({ params, searchParams }: { params: { id: string }, searchParams: { requested?: string; purchase_failed?: string; insufficient_credits?: string } }) {
  let listing: any = null
  let user: any = null
  let myConvoStatus: string | null = null
  let sellerRating: { average: number; count: number } | null = null

  try {
    const supabase = createClient()
    const [{ data: l }, { data: { user: u } }] = await Promise.all([
      supabase.from('listings').select('*, profiles(id, username, city, deleted_at)').eq('id', params.id).single(),
      supabase.auth.getUser(),
    ])
    listing = l
    user = u

    if (listing?.is_bundle) {
      const { data: books } = await supabase
        .from('listing_books').select('title, author, cover_url').eq('listing_id', listing.id).order('position', { ascending: true })
      listing.books = books ?? []
    }
    if (u) {
      const { data: c } = await supabase
        .from('conversations').select('exchange_status')
        .eq('listing_id', params.id).eq('buyer_id', u.id).maybeSingle()
      myConvoStatus = c?.exchange_status ?? null
    }
    const sellerId = (l?.profiles as any)?.id ?? l?.user_id
    if (sellerId) {
      const { data: ratingRows } = await supabase.from('reviews').select('rating').eq('seller_id', sellerId)
      sellerRating = averageRating((ratingRows ?? []).map((r: any) => r.rating))
    }
  } catch {
    const mock = MOCK_LISTINGS.find(l => l.id === params.id)
    if (mock) listing = { ...mock, profiles: mock.profiles }
  }

  if (!listing) notFound()

  // A deleted member's book, kept only so older message threads about it work.
  if (listing.status === 'removed') {
    return (
      <div className="home-v2">
        <div className="wrap ld-page" style={{ maxWidth: 680 }}>
          <Link href="/listings" className="ld-back">← Back to Browse</Link>
          <div className="ld-card">
            <div className="ld-body">
              <h1 className="ld-title">{listing.is_bundle ? (listing.bundle_name || listing.title) : listing.title}</h1>
              <p className="ld-author">by {listing.author}</p>
              <div className="ld-note muted">This book is no longer available.</div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const isOwner = user?.id === listing.user_id
  const isLoggedIn = !!user || !!cookies().get('lbe_demo_user')?.value

  let initialSaved = false
  if (user) {
    try {
      const supabase = createClient()
      const { data: saved } = await supabase
        .from('saved_listings').select('id').eq('user_id', user.id).eq('listing_id', params.id).maybeSingle()
      initialSaved = !!saved
    } catch {}
  }

  // Explain a blocked purchase: too few credits overall, or credits held by
  // the buyer's other pending requests (see lib/creditCheck.ts).
  let shortfall: CreditShortfall | null = null
  if (user && searchParams.insufficient_credits === '1') {
    try {
      const supabase = createClient()
      const [{ data: p }, { data: rows }, { data: books }] = await Promise.all([
        supabase.rpc('get_my_profile').maybeSingle<{ credits: number }>(),
        supabase.from('conversations')
          .select('exchange_status, listing_id')
          .eq('buyer_id', user.id).neq('listing_id', params.id),
        supabase.rpc('my_exchange_books'),
      ])
      if (p) shortfall = creditShortfall(p.credits, withBooks(rows ?? [], (books ?? []) as { id: string; status: string; book_count: number | null }[]), listing.book_count ?? 1)
    } catch {}
  }

  const isPending = searchParams.requested === '1' || myConvoStatus === 'requested'
  const avail = getListingAvailability((listing.status ?? 'active') as ListingStatus, {
    isOwner,
    isRequester: myConvoStatus === 'requested',
  })

  const displayPhotos = listingPhotos(listing)

  const displayTitle = listing.is_bundle ? (listing.bundle_name || listing.title) : listing.title
  const sellerName = displayName(listing.profiles, 'seller')

  return (
    <div className="home-v2">
      <div className="wrap ld-page" style={{ maxWidth: 680 }}>
        <Link href="/listings" className="ld-back">← Back to Browse</Link>

        <div className="ld-card">
          <PhotoGallery photos={displayPhotos} stockUrl={listing.cover_url} alt={displayTitle}>
            {!isOwner && (
              <HeartButton listingId={listing.id} isLoggedIn={isLoggedIn} initialSaved={initialSaved} />
            )}
            <span className="ld-credit">
              {listing.is_bundle ? `${listing.book_count ?? 1} credits` : '1 credit'}
            </span>
          </PhotoGallery>

          <div className="ld-body">
            <h1 className="ld-title">{displayTitle}</h1>
            <p className="ld-author">by {listing.author}</p>

            <div className="ld-tags">
              <span className="ld-tag cond">{conditionLabel(listing.condition)} Condition</span>
              {listing.genre && <span className="ld-tag">{listing.genre}</span>}
              {listing.isbn && <span className="ld-tag">ISBN {listing.isbn}</span>}
              <span className="ld-tag city">📍 {listing.profiles?.city || listing.city}</span>
            </div>

            {listing.description && <p className="ld-desc">{listing.description}</p>}

            {listing.is_bundle && (
              <>
                <h2 className="ld-section-h">Books in this Bundle</h2>
                <div className="ld-bundle">
                  {[{ title: listing.title, author: listing.author, cover_url: listing.cover_url }, ...(listing.books ?? [])]
                    .map((b: { title: string; author: string; cover_url: string | null }, i: number) => (
                      <div key={i} className="ld-bundle-book">
                        {b.cover_url && <img src={b.cover_url} alt="" />}
                        <div>
                          <div className="t">{b.title}</div>
                          <div className="a">{b.author}</div>
                        </div>
                      </div>
                    ))}
                </div>
              </>
            )}

            {/* Just redirected here from a purchase attempt: bring its message into view. */}
            {(searchParams.requested === '1' || searchParams.insufficient_credits === '1' || searchParams.purchase_failed === '1') && (
              <ScrollToPurchaseStatus />
            )}
            {searchParams.requested === '1' && !isOwner && <PurchaseRequestedModal sellerName={sellerName} />}
            <div className="ld-foot" id="purchase-status">
              <div className="ld-seller">
                <span>Listed by <strong>{displayName(listing.profiles, 'a neighbor')}</strong></span>
                {!listing.profiles?.deleted_at && <StarRatingBadge rating={sellerRating} sellerId={(listing.profiles as any)?.id ?? listing.user_id} />}
              </div>

              {isOwner ? (
                <Link href="/profile" className="btn btn-outline ld-quiet-btn">Manage Listing</Link>
              ) : searchParams.purchase_failed === '1' ? (
                <div className="ld-note error">Purchase failed — please try again or message the seller.</div>
              ) : searchParams.insufficient_credits === '1' ? (
                <div className="ld-stack">
                  <ShortfallNote shortfall={shortfall} />
                  <form action={saveListingAndGoToWallet}>
                    <input type="hidden" name="listing_id" value={params.id} />
                    <button type="submit" className="btn btn-primary">Buy Credits &amp; Save Listing</button>
                  </form>
                </div>
              ) : (isPending || avail === 'pending-mine') ? (
                <div className="ld-stack">
                  <div className="ld-note pending">
                    ⏳ Pending — waiting for <strong>{sellerName}</strong> to confirm
                  </div>
                  <Link href="/profile?tab=exchanges" className="ld-subtle-link">
                    View in Exchanges tab →
                  </Link>
                </div>
              ) : avail === 'pending-locked' ? (
                <div className="ld-stack">
                  <div className="ld-note pending">⏳ This book is currently pending with another buyer</div>
                  <form action={addTbrEntry}>
                    <input type="hidden" name="title" value={listing.title} />
                    <input type="hidden" name="author" value={listing.author} />
                    <input type="hidden" name="ol_work_key" value={listing.ol_work_key ?? ''} />
                    <input type="hidden" name="cover_url" value={listing.cover_url ?? ''} />
                    <input type="hidden" name="redirect_to" value="/profile?tab=tbr" />
                    <button type="submit" className="ld-link-btn">
                      📚 Add to my TBR — notify me if it reopens
                    </button>
                  </form>
                </div>
              ) : avail === 'unavailable' ? (
                <div className="ld-note muted">No longer available</div>
              ) : (
                <div className="ld-actions">
                  <form action={requestBookAction.bind(null, listing.id)}>
                    <button type="submit" className="btn btn-primary">
                      {listing.is_bundle ? `Purchase Bundle for ${listing.book_count ?? 1} Credits` : 'Purchase with 1 Credit'}
                    </button>
                  </form>
                  <form action={startConversationAction.bind(null, listing.id)}>
                    <button type="submit" className="btn btn-outline">Message Seller</button>
                  </form>
                </div>
              )}
            </div>
            {isLoggedIn && !isOwner && !listing.profiles?.deleted_at && (
              <div className="ld-safety">
                <MemberActions kind="listing" targetId={listing.id} memberId={listing.user_id} memberName={sellerName} />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
