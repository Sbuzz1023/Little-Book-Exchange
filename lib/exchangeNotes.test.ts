import { describe, it, expect } from 'vitest'
import { disputeNote, closedChatNote } from './exchangeNotes'

describe('disputeNote', () => {
  it('says who opened it only to the person who did', () => {
    expect(disputeNote('you')).toBe("You filed a dispute on this exchange. Our team is reviewing it, and credits are on hold until it's settled.")
    expect(disputeNote('you_blocked')).toBe("You blocked this member, so our team will settle this exchange. Credits are on hold until it's settled.")
  })
  it('gives everyone else one wording, so it never hints at a block or a suspension', () => {
    expect(disputeNote('other')).toBe("A dispute has been filed on this exchange. Our team is reviewing it, and credits are on hold until it's settled.")
  })
  it('is empty when there is no open dispute', () => expect(disputeNote(null)).toBeNull())
})

it('closedChatNote matches what the chat says', () => {
  expect(closedChatNote('you_blocked')).toBe('You blocked this member.')
  expect(closedChatNote('unavailable')).toBe("You can't message this member.")
  expect(closedChatNote(null)).toBeNull()
})
