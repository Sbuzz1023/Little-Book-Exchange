// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { GET } from './route'

vi.mock('server-only', () => ({}))
const purge = vi.fn()
vi.mock('@/lib/account/purgePhotos', () => ({ purgeMemberPhotos: (id: string) => purge(id) }))
const filters: unknown[][] = []
vi.mock('@/lib/supabase/serviceRole', () => ({
  createServiceRoleClient: () => ({
    from: (t: string) => t === 'conversations'
      ? { select: () => ({ eq: () => ({ or: async () => ({ data: [{ id: 'c1' }], error: null }) }) }) }
      : { select: () => ({
          not: (...a: unknown[]) => { filters.push(['not', ...a]); return {
            is: (...b: unknown[]) => { filters.push(['is', ...b]); return { limit: async () => ({ data: [{ id: 'gone-1' }, { id: 'gone-2' }], error: null }) } },
          } },
        }) },
    rpc: async () => ({ data: 'completed_auto_timeout' }),
  }),
}))

const get = (secret = 's3cret') => GET(new NextRequest('http://x/api/cron/resolve-pickups', { headers: { authorization: `Bearer ${secret}` } }))

describe('daily cron', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 's3cret'
    filters.length = 0
    purge.mockReset().mockResolvedValue(true)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('needs the secret', async () => {
    expect((await get('wrong')).status).toBe(401)
    expect(purge).not.toHaveBeenCalled()
  })

  it('retries photo cleanup for deleted members whose photos remain', async () => {
    purge.mockResolvedValueOnce(false)
    expect(await (await get()).json()).toEqual({ checked: 1, resolved: 1, photosPurged: 1 })
    expect(purge.mock.calls).toEqual([['gone-1'], ['gone-2']])
    expect(filters).toEqual([['not', 'deleted_at', 'is', null], ['is', 'photos_purged_at', null]])
  })

  it('still resolves pickups when photo cleanup throws', async () => {
    purge.mockRejectedValue(new Error('down'))
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ checked: 1, resolved: 1, photosPurged: 0 })
  })
})
