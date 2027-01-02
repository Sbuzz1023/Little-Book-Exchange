import { it, expect, vi } from 'vitest'
import { usernameError } from './checkUsername'

const client = (result: unknown) => ({ rpc: vi.fn(async () => result) }) as any

it('refuses an offensive username', async () => {
  const db = client({ data: false, error: null })
  expect(await usernameError(db, 'zorkle')).toBe('Please remove offensive language and try again.')
  expect(db.rpc).toHaveBeenCalledWith('username_allowed', { p_username: 'zorkle' })
})
it('allows the rest, and does not block sign-up when the check itself fails', async () => {
  expect(await usernameError(client({ data: true, error: null }), 'sally')).toBeNull()
  expect(await usernameError(client({ data: null, error: { message: 'x' } }), 'sally')).toBeNull()
})
