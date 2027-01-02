import { describe, it, expect } from 'vitest'
import { friendlyDbError } from './friendlyDbError'

describe('friendlyDbError', () => {
  it.each(['Please remove offensive language and try again.', 'Your account is suspended.'])('passes through "%s"', (msg) => {
    expect(friendlyDbError(msg, 'Nope')).toBe(msg)
    expect(friendlyDbError(`Database error: ${msg}`, 'Nope')).toBe(msg)
  })
  it.each([undefined, 'duplicate key value violates unique constraint'])('hides anything else (%s)', (msg) => {
    expect(friendlyDbError(msg, 'Nope')).toBe('Nope')
  })
})
