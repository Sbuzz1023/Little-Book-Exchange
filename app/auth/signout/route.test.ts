// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from './route'

const signOut = vi.fn()
vi.mock('@/lib/supabase/server', () => ({ createClient: () => ({ auth: { signOut } }) }))

const get = (query = '') => GET(new NextRequest(`http://x/auth/signout${query}`, { headers: { cookie: 'sb-abc-auth-token.0=a; sb-abc-auth-token.1=b; other=c' } }))

describe('GET /auth/signout', () => {
  it('goes home as before', async () => {
    const res = await get()
    expect(res.headers.get('location')).toBe('http://x/')
  })

  it('after a deletion, clears the leftover session even though sign-out fails, and says so on the homepage', async () => {
    signOut.mockRejectedValue(new Error('user not found'))
    const res = await get('?account_deleted=1')
    expect(res.headers.get('location')).toBe('http://x/?account_deleted=1')
    const cleared = res.headers.getSetCookie().filter(c => /Max-Age=0|1970/.test(c)).map(c => c.split('=')[0])
    expect(cleared).toEqual(expect.arrayContaining(['sb-abc-auth-token.0', 'sb-abc-auth-token.1']))
    expect(cleared).not.toContain('other')
  })
})
