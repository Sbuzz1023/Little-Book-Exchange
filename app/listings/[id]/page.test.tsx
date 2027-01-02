import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import ListingDetailPage from './page'

vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') }, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('./actions', () => ({ startConversationAction: vi.fn(), requestBookAction: vi.fn() }))
vi.mock('@/lib/actions/tbrEntries', () => ({ addTbrEntry: vi.fn() }))
vi.mock('@/lib/actions/savedListings', () => ({ saveListingAndGoToWallet: vi.fn() }))
vi.mock('@/lib/actions/safety', () => ({ reportContent: vi.fn(), blockMember: vi.fn(), getBlockPreview: vi.fn() }))
vi.mock('@/components/HeartButton', () => ({ default: () => <button>Save</button> }))

let listing: Record<string, unknown>
let user: { id: string } | null = null
let rpcs: Record<string, unknown> = {}
const selects: Record<string, string> = {}
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc: (fn: string) => Object.assign(Promise.resolve({ data: rpcs[fn] ?? null }), { maybeSingle: async () => ({ data: rpcs[fn] ?? null }) }),
    from: (table: string) => {
      const result = table === 'listings' ? { data: listing }
        : table === 'conversations' ? { data: [{ listing_id: 'hidden-book', exchange_status: 'confirmed' }] }
        : { data: [{ rating: 5 }] }
      const chain: any = {
        select: (cols: string) => { selects[table] = cols; return chain },
        eq: () => chain, neq: () => chain, maybeSingle: async () => ({ data: null }), order: () => chain, single: async () => result,
        then: (r: (v: unknown) => void) => Promise.resolve(result).then(r),
      }
      return chain
    },
  }),
}))

const show = async (searchParams = {}) => render(await ListingDetailPage({ params: { id: 'l1' }, searchParams }))

describe('listing page and deleted members', () => {
  beforeEach(() => {
    listing = {
      id: 'l1', user_id: 's1', title: 'Emma', author: 'Jane Austen', condition: 'good', city: '', status: 'sold',
      cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg',
      profiles: { id: 's1', username: null, city: '', deleted_at: '2026-12-31T00:00:00Z' },
    }
  })

  it('says a removed book is no longer available, with the way back to Browse and nothing to act on', async () => {
    listing.status = 'removed'
    const { container } = await show()
    expect(screen.getByText('This book is no longer available.')).toBeInTheDocument()
    expect(container.querySelector('a[href="/listings"]')).not.toBeNull()
    expect(container.querySelector('button, form, img')).toBeNull()
  })

  it('credits a sold book to Deleted user, with no rating link', async () => {
    const { container } = await show()
    expect(selects.listings).toContain('deleted_at')
    expect(container.textContent).toContain('Listed by Deleted user')
    expect(container.querySelector('a[href^="/sellers/"]')).toBeNull()
  })

  it('still names and rates a current member', async () => {
    listing.profiles = { id: 's1', username: 'sally', city: 'Peoria', deleted_at: null }
    const { container } = await show()
    expect(container.textContent).toContain('Listed by sally')
    expect(container.querySelector('a[href="/sellers/s1/reviews"]')).not.toBeNull()
  })
})

describe('listing page for a signed-in member', () => {
  beforeEach(() => {
    user = { id: 'me' }
    rpcs = { get_my_profile: { credits: 2 }, my_exchange_books: [{ id: 'hidden-book', status: 'sold', book_count: 2 }] }
    listing = {
      id: 'l1', user_id: 's1', title: 'Emma', author: 'Jane Austen', condition: 'good', city: '', status: 'active',
      profiles: { id: 's1', username: 'sally', city: '', deleted_at: null },
    }
  })

  it('offers Report and Block on someone else’s book only', async () => {
    const first = await show()
    expect(screen.getByRole('button', { name: 'Report' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Block' })).toBeInTheDocument()
    first.unmount()
    user = { id: 's1' }
    const own = await show()
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
    own.unmount()
    user = null
    await show()
    expect(screen.queryByRole('button', { name: 'Report' })).toBeNull()
  })

  it('counts credits held by a book it can no longer show', async () => {
    const { container } = await show({ insufficient_credits: '1' })
    expect(container.textContent).toMatch(/2 credits/)
    expect(container.textContent).toMatch(/pending|held|hold|waiting/i)
  })
})
