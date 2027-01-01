// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { POST } from './route'

vi.mock('server-only', () => ({}))
let auth: { user: { id: string; email: string } } | null
vi.mock('@/lib/supabase/fromBearer', () => ({ userFromBearer: () => Promise.resolve(auth) }))
const del = vi.fn()
vi.mock('@/lib/account/deleteAccount', () => ({ deleteAccount: (...a: unknown[]) => del(...a) }))

const req = (body: unknown) => new Request('http://x/api/account/delete', { method: 'POST', body: JSON.stringify(body) })

describe('POST /api/account/delete', () => {
  beforeEach(() => {
    auth = { user: { id: 'me', email: 'me@example.com' } }
    del.mockReset().mockResolvedValue('ok')
  })

  it('refuses a caller without a valid token', async () => {
    auth = null
    expect((await POST(req({ password: 'pw' }))).status).toBe(401)
    expect(del).not.toHaveBeenCalled()
  })

  it.each([{}, { password: '' }, { password: 5 }, null])('needs a password: %j', async (body) => {
    expect((await POST(req(body))).status).toBe(400)
    expect(del).not.toHaveBeenCalled()
  })

  it("deletes the token's own user, whatever id the body names", async () => {
    await POST(req({ password: 'pw', id: 'victim', user_id: 'victim' }))
    expect(del).toHaveBeenCalledWith(expect.objectContaining({ id: 'me' }), 'pw')
  })

  it.each([['ok', 200], ['wrong_password', 403], ['open_dispute', 409], ['admin', 409], ['error', 500]])('%s → %i', async (status, code) => {
    del.mockResolvedValue(status)
    const res = await POST(req({ password: 'pw' }))
    expect(res.status).toBe(code)
    expect(await res.json()).toEqual({ status })
  })
})
