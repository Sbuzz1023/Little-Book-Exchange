// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { deleteAccount } from './deleteAccount'

vi.mock('server-only', () => ({}))
const signIn = vi.fn()
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { signInWithPassword: signIn } }) }))
const rpc = vi.fn()
vi.mock('@/lib/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({ rpc }) }))
const purge = vi.fn()
vi.mock('./purgePhotos', () => ({ purgeMemberPhotos: (id: string) => purge(id) }))

const me = { id: 'me-1', email: 'me@example.com' }

describe('deleteAccount', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    signIn.mockReset().mockResolvedValue({ data: { user: { id: 'me-1' } }, error: null })
    rpc.mockReset().mockResolvedValue({ data: 'ok', error: null })
    purge.mockReset().mockResolvedValue(true)
  })

  it('checks the password, deletes that member, then removes their photos', async () => {
    expect(await deleteAccount(me, 'pw')).toBe('ok')
    expect(signIn).toHaveBeenCalledWith({ email: 'me@example.com', password: 'pw' })
    expect(rpc).toHaveBeenCalledWith('delete_account', { p_user_id: 'me-1' })
    expect(purge).toHaveBeenCalledWith('me-1')
  })

  it('deletes nothing when the password is wrong', async () => {
    signIn.mockResolvedValue({ data: { user: null }, error: { code: 'invalid_credentials', status: 400 } })
    expect(await deleteAccount(me, 'nope')).toBe('wrong_password')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does not blame the password when sign-in itself is down or rate limited', async () => {
    signIn.mockResolvedValue({ data: { user: null }, error: { code: 'over_request_rate_limit', status: 429 } })
    expect(await deleteAccount(me, 'pw')).toBe('error')
    signIn.mockRejectedValue(new Error('network'))
    expect(await deleteAccount(me, 'pw')).toBe('error')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses a member with no email, or credentials that belong to someone else', async () => {
    expect(await deleteAccount({ id: 'me-1', email: null }, 'pw')).toBe('error')
    signIn.mockResolvedValue({ data: { user: { id: 'other' } }, error: null })
    expect(await deleteAccount(me, 'pw')).toBe('error')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('still succeeds when photo cleanup fails or throws', async () => {
    purge.mockResolvedValue(false)
    expect(await deleteAccount(me, 'pw')).toBe('ok')
    purge.mockRejectedValue(new Error('down'))
    expect(await deleteAccount(me, 'pw')).toBe('ok')
  })

  it('retries once on a deadlock, then gives up', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '40P01' } })
    expect(await deleteAccount(me, 'pw')).toBe('ok')
    rpc.mockClear().mockResolvedValue({ data: null, error: { code: '40P01' } })
    expect(await deleteAccount(me, 'pw')).toBe('error')
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it.each(['open_dispute', 'admin'] as const)('passes on %s without touching photos', async (status) => {
    rpc.mockResolvedValue({ data: status, error: null })
    expect(await deleteAccount(me, 'pw')).toBe(status)
    expect(purge).not.toHaveBeenCalled()
  })

  it('treats any other answer as an error', async () => {
    rpc.mockResolvedValue({ data: 'not_found', error: null })
    expect(await deleteAccount(me, 'pw')).toBe('error')
    expect(purge).not.toHaveBeenCalled()
  })
})
