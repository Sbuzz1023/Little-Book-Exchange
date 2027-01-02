import { describe, it, expect, vi, beforeEach } from 'vitest'
import ProfilePage from './page'

vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`) } }))
vi.mock('./DashboardClient', () => ({ default: () => null }))
vi.mock('./actions', async importOriginal =>
  Object.fromEntries(Object.keys(await importOriginal<object>()).map(k => [k, vi.fn()])))

// A tiny stand-in for the database: rows per table, with the filters this page uses applied.
let tables: Record<string, any[]>
let rpcs: Record<string, any>
function query(rows: any[]) {
  const q: any = {
    select: () => q, order: () => q, limit: () => q, or: () => q, is: () => q, not: () => q,
    eq: (c: string, v: unknown) => query(rows.filter(r => r[c] === v)),
    neq: (c: string, v: unknown) => query(rows.filter(r => r[c] !== v)),
    in: (c: string, v: unknown[]) => query(rows.filter(r => v.includes(r[c]))),
    single: async () => ({ data: rows[0] ?? null, error: null }),
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (ok: any, no: any) => Promise.resolve({ data: rows, error: null }).then(ok, no),
  }
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'me', email: 'me@example.com' } } }) },
    from: (t: string) => query(tables[t] ?? []),
    rpc: (fn: string) => query(rpcs[fn] ?? []),
  }),
}))

const props = async () => ((await ProfilePage({ searchParams: {} } as any)) as any).props

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test')
  tables = {
    listings: [{ id: 'mine', user_id: 'me', status: 'active' }, { id: 'taken-down', user_id: 'me', status: 'removed' }],
    conversations: [
      { id: 'c1', listing_id: 'hidden', buyer_id: 'me', seller_id: 'them', exchange_status: 'confirmed', created_at: '2026-12-01T00:00:00Z' },
      { id: 'c2', listing_id: 'seen', buyer_id: 'me', seller_id: 'pal', exchange_status: 'completed', created_at: '2026-12-02T00:00:00Z' },
    ],
    profiles: [{ id: 'them', username: 'tam' }, { id: 'pal', username: 'pal' }, { id: 'me', username: 'me' }],
    member_blocks: [{ blocker_id: 'me', blocked_id: 'them' }],
  }
  rpcs = {
    get_my_profile: [{ id: 'me', username: 'me' }],
    my_exchange_books: [{ id: 'hidden', title: 'Emma', author: 'Austen', visible: false }, { id: 'seen', title: 'Dune', author: 'Herbert', visible: true }],
    my_disputed_exchanges: [{ conversation_id: 'c1', is_open: true, settled: false }, { conversation_id: 'c2', is_open: false, settled: true }],
    my_closed_threads: [{ conversation_id: 'c1', reason: 'you_blocked' }],
  }
})

describe('dashboard data', () => {
  it('leaves out a listing that was taken down', async () => {
    expect((await props()).listings.map((l: any) => l.id)).toEqual(['mine'])
  })

  it('keeps the title of a hidden book and marks the chat closed', async () => {
    const byId = Object.fromEntries((await props()).exchanges.map((e: any) => [e.id, e]))
    expect(byId.c1).toMatchObject({ closedReason: 'you_blocked', bookVisible: false, hasOpenDispute: true, settledByTeam: false })
    expect(byId.c1.listings.title).toBe('Emma')
    expect(byId.c2).toMatchObject({ closedReason: null, bookVisible: true, hasOpenDispute: false, settledByTeam: true })
  })

  it.each([
    ['me', 'member', 'you'],
    ['me', 'block', 'you_blocked'],
    ['them', 'member', 'other'], // an admin can read disputes other people filed
  ])('knows whose dispute it is (filed by %s, %s)', async (reporter_id, source, disputeBy) => {
    tables.disputes = [{ conversation_id: 'c1', reporter_id, source, status: 'open' }]
    const byId = Object.fromEntries((await props()).exchanges.map((e: any) => [e.id, e.disputeBy]))
    expect(byId).toEqual({ c1: disputeBy, c2: null })
  })

  it('names the members you blocked', async () => {
    expect((await props()).blockedMembers).toEqual([{ id: 'them', name: 'tam' }])
  })
})
