export type DisputeStatus = 'open' | 'resolved' | 'unresolved'
export type DisputeSource = 'member' | 'block' | 'suspend'
export type DisputeOutcome = 'completed' | 'cancelled' | 'dismissed' | 'closed'

export type RawDispute = {
  id: string
  conversation_id: string
  reporter_id: string | null
  message: string
  status: DisputeStatus
  created_at: string
  resolved_at: string | null
  admin_read_at?: string | null
  source?: DisputeSource
  outcome?: DisputeOutcome | null
  counts?: boolean
  against_id?: string | null
}

export type ConversationParticipants = {
  id: string
  listing_id: string | null
  buyer_id: string
  seller_id: string
  exchange_status?: string
  buyer_picked_up_at?: string | null
  seller_picked_up_at?: string | null
}

export type EnrichedDispute = {
  id: string
  conversationId: string
  message: string
  status: DisputeStatus
  createdAt: string
  resolvedAt: string | null
  adminReadAt: string | null
  reporterId: string | null
  reporterName: string
  otherPartyId: string | null
  buyerId: string | null
  sellerId: string | null
  otherPartyName: string
  bookTitle: string
  source: DisputeSource
  outcome: DisputeOutcome | null
  counts: boolean
  exchangeStatus: string | null
  bookCount: number
  buyerPickedUpAt: string | null
  sellerPickedUpAt: string | null
  buyerName: string
  sellerName: string
  // False when dismissing would strand them: blocked or suspended members
  // can't finish an exchange.
  canDismiss: boolean
}

export type DisputeExtras = {
  bookCounts?: Record<string, number>
  blocks?: { blocker_id: string; blocked_id: string }[]
  suspendedIds?: string[]
}

export function enrichDisputes(
  disputes: RawDispute[],
  conversations: ConversationParticipants[],
  listingTitles: Record<string, string>,
  userNames: Record<string, string>,
  { bookCounts = {}, blocks = [], suspendedIds = [] }: DisputeExtras = {}
): EnrichedDispute[] {
  const convoMap: Record<string, ConversationParticipants> = {}
  for (const c of conversations) convoMap[c.id] = c

  return disputes.map(d => {
    const convo = convoMap[d.conversation_id]
    const otherPartyId = d.against_id ?? (convo
      ? (d.reporter_id === convo.buyer_id ? convo.seller_id : convo.buyer_id)
      : null)
    const pair = convo ? [convo.buyer_id, convo.seller_id] : []
    const stuck = convo?.exchange_status === 'confirmed' && (
      pair.some(id => suspendedIds.includes(id))
      || blocks.some(b => pair.includes(b.blocker_id) && pair.includes(b.blocked_id))
    )

    return {
      id: d.id,
      conversationId: d.conversation_id,
      message: d.message,
      status: d.status,
      createdAt: d.created_at,
      resolvedAt: d.resolved_at,
      adminReadAt: d.admin_read_at ?? null,
      reporterId: d.reporter_id,
      reporterName: (d.reporter_id && userNames[d.reporter_id]) || 'Unknown',
      otherPartyId,
      buyerId: convo?.buyer_id ?? null,
      sellerId: convo?.seller_id ?? null,
      otherPartyName: otherPartyId ? (userNames[otherPartyId] ?? 'Unknown') : 'Unknown',
      bookTitle: convo?.listing_id ? (listingTitles[convo.listing_id] ?? 'Unknown book') : 'Unknown book',
      source: d.source ?? 'member',
      outcome: d.outcome ?? null,
      counts: d.counts ?? true,
      exchangeStatus: convo?.exchange_status ?? null,
      bookCount: (convo?.listing_id && bookCounts[convo.listing_id]) || 1,
      buyerPickedUpAt: convo?.buyer_picked_up_at ?? null,
      sellerPickedUpAt: convo?.seller_picked_up_at ?? null,
      buyerName: (convo && userNames[convo.buyer_id]) ?? 'Unknown',
      sellerName: (convo && userNames[convo.seller_id]) ?? 'Unknown',
      canDismiss: !stuck,
    }
  })
}

export type DisputeTally = { filed: number; against: number }

export function buildDisputeTally(disputes: EnrichedDispute[]): Record<string, DisputeTally> {
  const tally: Record<string, DisputeTally> = {}

  function bump(userId: string, key: keyof DisputeTally) {
    if (!tally[userId]) tally[userId] = { filed: 0, against: 0 }
    tally[userId][key]++
  }

  for (const d of disputes) {
    if (d.reporterId) bump(d.reporterId, 'filed')
    if (d.otherPartyId && d.counts) bump(d.otherPartyId, 'against')
  }

  return tally
}
