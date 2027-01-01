// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { deleteMyAccount } from './actions'

let user: { id: string; email: string } | null
vi.mock('@/lib/supabase/server', () => ({ createClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }) }))
const del = vi.fn()
vi.mock('@/lib/account/deleteAccount', () => ({ deleteAccount: (...a: unknown[]) => del(...a) }))

const form = (o: Record<string, string>) => { const f = new FormData(); for (const k in o) f.set(k, o[k]); return f }

describe('deleteMyAccount', () => {
  beforeEach(() => { user = { id: 'me', email: 'me@example.com' }; del.mockReset().mockResolvedValue('ok') })

  it('deletes the signed-in member, whatever id the form holds', async () => {
    expect(await deleteMyAccount(form({ password: 'pw', id: 'victim' }))).toEqual({ ok: true })
    expect(del).toHaveBeenCalledWith(expect.objectContaining({ id: 'me' }), 'pw')
  })

  it('needs a signed-in member and a password', async () => {
    expect(await deleteMyAccount(form({}))).toEqual({ ok: false, error: 'Enter your password.' })
    user = null
    expect(await deleteMyAccount(form({ password: 'pw' }))).toEqual({ ok: false, error: 'Please sign in.' })
    expect(del).not.toHaveBeenCalled()
  })

  it.each([
    ['wrong_password', "That password isn't right."],
    ['open_dispute', 'You have an open dispute. We need to settle it before your account can be deleted.'],
    ['admin', "Admin accounts can't be deleted here."],
    ['error', 'Something went wrong and your account was not deleted. Please try again.'],
  ])('%s → a plain message', async (status, error) => {
    del.mockResolvedValue(status)
    expect(await deleteMyAccount(form({ password: 'pw' }))).toEqual({ ok: false, error })
  })
})
