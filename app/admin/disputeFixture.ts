import type { EnrichedDispute } from '@/lib/disputeEnrichment'

// Test data: a member dispute on a confirmed 3-credit exchange (Alex buys from Sam).
export function makeDispute(over: Partial<EnrichedDispute> = {}): EnrichedDispute {
  return {
    id: 'd1', conversationId: 'c1', message: 'Book never showed up', status: 'open',
    createdAt: '2026-08-01T00:00:00.000Z', resolvedAt: null, adminReadAt: null,
    reporterId: 'u1', reporterName: 'Alex', otherPartyId: 'u2', otherPartyName: 'Sam',
    buyerId: 'u1', sellerId: 'u2', buyerName: 'Alex', sellerName: 'Sam', bookTitle: 'Dune',
    source: 'member', outcome: null, counts: true, fault: null, faultNote: '', exchangeStatus: 'confirmed', bookCount: 3,
    buyerPickedUpAt: null, sellerPickedUpAt: null, canDismiss: true, stuckBecause: [], ...over,
  }
}
