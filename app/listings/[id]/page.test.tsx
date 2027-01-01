import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import ListingDetailPage from './page'

vi.mock('next/headers', () => ({ cookies: () => ({ get: () => undefined }) }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') }, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
vi.mock('./actions', () => ({ startConversationAction: vi.fn(), requestBookAction: vi.fn() }))
vi.mock('@/lib/actions/tbrEntries', () => ({ addTbrEntry: vi.fn() }))
vi.mock('@/lib/actions/savedListings', () => ({ saveListingAndGoToWallet: vi.fn() }))
vi.mock('@/components/HeartButton', () => ({ default: () => <button>Save</button> }))

let listing: Record<string, unknown>
const selects: Record<string, string> = {}
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: null } }) },
    from: (table: string) => {
      const result = table === 'listings' ? { data: listing } : { data: [{ rating: 5 }] }
      const chain: any = {
        select: (cols: string) => { selects[table] = cols; return chain },
        eq: () => chain, order: () => chain, single: async () => result,
        then: (r: (v: unknown) => void) => Promise.resolve(result).then(r),
      }
      return chain
    },
  }),
}))

const show = async () => render(await ListingDetailPage({ params: { id: 'l1' }, searchParams: {} }))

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
