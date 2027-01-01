import { render } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import SellerReviewsPage from './page'

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NOT_FOUND') } }))

let seller: Record<string, unknown>
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    from: (table: string) => ({
      select: () => table === 'reviews'
        ? { eq: () => ({ order: async () => ({ data: [{ id: 'r1', rating: 5, text: 'Lovely', created_at: '2026-01-01T00:00:00Z', reviewer_id: 'gone' }] }) }) }
        : {
            eq: () => ({ single: async () => ({ data: seller }) }),
            in: async () => ({ data: [{ id: 'gone', username: null, deleted_at: '2026-12-31T00:00:00Z' }] }),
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
