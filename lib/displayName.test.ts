import { describe, it, expect } from 'vitest'
import { displayName } from './displayName'

describe('displayName', () => {
  it('shows "Deleted user" once the account is gone, even if a name came along', () => {
    expect(displayName({ username: null, deleted_at: '2026-12-31T00:00:00Z' }, 'Neighbor')).toBe('Deleted user')
    expect(displayName({ username: 'sally', name: 'Sally', deleted_at: '2026-12-31T00:00:00Z' }, 'Neighbor')).toBe('Deleted user')
  })
  it('prefers name, then username, then the fallback', () => {
    expect(displayName({ username: 'sally', name: 'Sally' }, 'Neighbor')).toBe('Sally')
    expect(displayName({ username: 'sally', name: null, deleted_at: null }, 'Neighbor')).toBe('sally')
    expect(displayName({ username: '' }, 'Neighbor')).toBe('Neighbor')
    expect(displayName(null, 'Unknown')).toBe('Unknown')
    expect(displayName(undefined, 'Unknown')).toBe('Unknown')
  })
})
