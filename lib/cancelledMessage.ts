// Empty on exchanges cancelled by an account deletion.
export type CancelReason = 'account_deleted' | 'member' | 'buyer' | 'admin'

const TEXT: Record<CancelReason, { buyer: string; seller: string }> = {
  account_deleted: {
    buyer: "Plot twist! This exchange was cancelled because the seller deleted their account. We're sorry for the inconvenience. We've returned your credits, so you're free to pick your next read.",
    seller: "Plot twist! This exchange was cancelled because the buyer deleted their account. We're sorry for the inconvenience. We've put your book back on the shelf for its next reader.",
  },
  // A block or a suspension. Says nothing about which, or who.
  member: {
    buyer: 'This exchange was cancelled. Your credits are available again.',
    seller: 'This exchange was cancelled. Your book is available again.',
  },
  buyer: {
    buyer: 'You cancelled this request.',
    seller: 'The buyer cancelled this request. Your book is available again.',
  },
  admin: {
    buyer: 'Our team reviewed this exchange and cancelled it. Your credits are available again.',
    seller: "Our team reviewed this exchange and cancelled it. Your book is paused in your listings. Unpause it when you're ready.",
  },
}

// What a member reads in History when an exchange was cancelled.
export function cancelledMessage(role: 'buyer' | 'seller', reason: CancelReason | null): string {
  return TEXT[reason ?? 'account_deleted'][role]
}
