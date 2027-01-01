import { render } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import HomePage from './page'

vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/' }))
vi.mock('@/app/profile/actions', () => ({ startSupportConversationAndRedirect: vi.fn() }))

// Records the filters on each count query.
const counts: Record<string, string[]> = {}
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    rpc: async () => ({ data: null }),
    from: (table: string) => ({
      select: (_: string, opts?: { head?: boolean }) => {
        const filters: string[] = []
        if (opts?.head) counts[table] = filters
        const chain: any = {
          then: (r: (v: unknown) => void) => Promise.resolve({ data: [], count: 3 }).then(r),
        }
        for (const m of ['eq', 'neq', 'is', 'order', 'limit']) chain[m] = (...a: unknown[]) => { filters.push([m, ...a.map(String)].join(' ')); return chain }
        return chain
      },
    }),
  }),
}))

describe('homepage', () => {
  it('leaves deleted members and their removed books out of the community numbers', async () => {
    render(await HomePage())
    expect(counts.listings).toEqual(['neq status removed'])
    expect(counts.profiles).toEqual(['is deleted_at null'])
  })
})
