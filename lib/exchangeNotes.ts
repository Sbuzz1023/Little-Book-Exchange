// Who opened the dispute, as far as this member may know.
export type DisputeBy = 'you' | 'you_blocked' | 'other'
export type ClosedReason = 'you_blocked' | 'unavailable'

const UNTIL = "credits are on hold until it's settled."

// 'other' covers a dispute the other member filed, one opened because they
// blocked you, and one opened because someone was suspended. Keep one wording
// for all three: a different one would give away a block or a suspension.
export function disputeNote(by: DisputeBy | null | undefined): string | null {
  if (by === 'you') return `You filed a dispute on this exchange. Our team is reviewing it, and ${UNTIL}`
  if (by === 'you_blocked') return `You blocked this member, so our team will settle this exchange. C${UNTIL.slice(1)}`
  if (by === 'other') return `A dispute has been filed on this exchange. Our team is reviewing it, and ${UNTIL}`
  return null
}

export function closedChatNote(reason: ClosedReason | null | undefined): string | null {
  if (reason === 'you_blocked') return 'You blocked this member.'
  if (reason === 'unavailable') return "You can't message this member."
  return null
}
