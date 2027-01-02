import { describe, it, expect } from 'vitest'
import { cancelledMessage } from './cancelledMessage'

describe('cancelledMessage', () => {
  it.each([
    ['buyer', 'member', 'This exchange was cancelled. Your credits are available again.'],
    ['seller', 'member', 'This exchange was cancelled. Your book is available again.'],
    ['buyer', 'buyer', 'You cancelled this request.'],
    ['seller', 'buyer', 'The buyer cancelled this request. Your book is available again.'],
    ['buyer', 'admin', 'Our team reviewed this exchange and cancelled it. Your credits are available again.'],
    ['seller', 'admin', "Our team reviewed this exchange and cancelled it. Your book is paused in your listings. Unpause it when you're ready."],
  ] as const)('%s, %s', (role, reason, text) => {
    expect(cancelledMessage(role, reason)).toBe(text)
  })
  it.each([null, 'account_deleted'] as const)('explains a deleted account (%s)', (reason) => {
    expect(cancelledMessage('buyer', reason)).toMatch(/the seller deleted their account/)
    expect(cancelledMessage('seller', reason)).toMatch(/the buyer deleted their account/)
  })
})
