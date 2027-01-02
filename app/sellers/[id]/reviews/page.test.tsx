import { render } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import SellerReviewsPage from './page'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') }, useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))

let seller: Record<string, unknown>
let user: { id: string } | null = null
let blocked: unknown = null
vi.mock('@/lib/actions/safety', () => ({ reportContent: vi.fn(), blockMember: vi.fn(), getBlockPreview: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    from: (table: string) => ({
      select: () => table === 'member_blocks'
        ? { eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: blocked }) }) }) }
        : table === 'reviews'
        ? { eq: () => ({ order: async () => ({ data: [{ id: 'r1', rating: 5, text: 'Lovely', created_at: '2026-01-01T00:00:00Z', reviewer_id: 'gone' }, { id: 'r2', rating: 1, text: 'Rude', created_at: '2026-01-02T00:00:00Z', reviewer_id: 'rob' }] }) }) }
        : {
            eq: () => ({ single: async () => ({ data: seller }) }),
            in: async () => ({ data: [{ id: 'gone', username: null, deleted_at: '2026-12-31T00:00:00Z' }, { id: 'rob', username: 'rob', deleted_at: null }] }),
          },
    }),
  }),
}))

describe('seller reviews page', () => {
  beforeEach(() => { seller = { id: 's1', username: 'sally', deleted_at: null } })

  it('shows a deleted reviewer as Deleted user and keeps their review', async () => {
    const { container } = render(await SellerReviewsPage({ params: { id: 's1' } }))
    expect(container.textContent).toContain("sally's Reviews")
    expect(container.textContent).toContain('Deleted user')
    expect(container.textContent).toContain('Lovely')
  })

  it('is not found for a deleted seller', async () => {
    seller = { id: 's1', username: null, deleted_at: '2026-12-31T00:00:00Z' }
    await expect(SellerReviewsPage({ params: { id: 's1' } })).rejects.toThrow('NOT_FOUND')
  })
})

describe('reporting from the reviews page', () => {
  const buttons = (c: HTMLElement) => Array.from(c.querySelectorAll('button')).map(b => b.textContent)
  const show = async () => render(await SellerReviewsPage({ params: { id: 's1' } })).container
  beforeEach(() => { seller = { id: 's1', username: 'sally', deleted_at: null }; blocked = null })

  it('offers Report and Block for the member, and Report on each current member’s review', async () => {
    user = { id: 'me' }
    expect(buttons(await show())).toEqual(['Report', 'Block', 'Report'])
    blocked = { blocked_id: 's1' }
    expect(buttons(await show())).toEqual(['Report', 'Report'])
  })
  it('offers nothing when signed out, on your own page, or on your own review', async () => {
    user = null
    expect(buttons(await show())).toEqual([])
    user = { id: 's1' }
    expect(buttons(await show())).toEqual(['Report'])
    user = { id: 'rob' }
    expect(buttons(await show())).toEqual(['Report', 'Block'])
  })
})
