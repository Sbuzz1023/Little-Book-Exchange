import { render, screen } from '@testing-library/react'
import { it, expect, vi, beforeEach } from 'vitest'
import MemberHistory from './MemberHistory'
import { getMemberHistory } from '@/lib/actions/adminSafety'

vi.mock('@/lib/actions/adminSafety', () => ({ getMemberHistory: vi.fn() }))
beforeEach(() => vi.clearAllMocks())

it('shows every credit change and how each exchange ended', async () => {
  vi.mocked(getMemberHistory).mockResolvedValue({ ok: true, history: {
    credits: [
      { id: '1', amount: 3, reason: 'sale_earned', title: 'Dune', created_at: '2026-12-02T12:00:00Z' },
      { id: '2', amount: -1, reason: 'purchase_spent', title: null, created_at: '2026-12-01T12:00:00Z' },
      { id: '3', amount: 2, reason: 'admin_adjustment', title: null, created_at: '2026-11-01T12:00:00Z' },
    ],
    exchanges: [
      { id: 'a', role: 'seller', other: 'sam', title: 'Dune', status: 'completed', at: '2026-12-02T12:00:00Z' },
      { id: 'b', role: 'buyer', other: null, title: 'Emma', status: 'cancelled', at: '2026-12-01T12:00:00Z' },
    ],
  } })
  render(<MemberHistory userId="u1" refreshOn={null} />)
  const credits = await screen.findByTestId('credit-history')
  expect(Array.from(credits.querySelectorAll('li')).map(l => l.textContent)).toEqual([
    expect.stringMatching(/\+3.*Sold a book: Dune/), expect.stringMatching(/-1.*Bought a book/), expect.stringMatching(/\+2.*Changed by an admin/),
  ])
  expect(Array.from(screen.getByTestId('exchange-history').querySelectorAll('li')).map(l => l.textContent)).toEqual([
    expect.stringMatching(/Dune.*Selling to sam.*Completed/), expect.stringMatching(/Emma.*Buying from Deleted user.*Cancelled/),
  ])
})

it('says when there is nothing, and when it could not load', async () => {
  vi.mocked(getMemberHistory).mockResolvedValueOnce({ ok: true, history: { credits: [], exchanges: [] } })
  const first = render(<MemberHistory userId="u1" refreshOn={null} />)
  expect(await screen.findByText('No credit changes yet.')).toBeInTheDocument()
  expect(screen.getByText('No exchanges yet.')).toBeInTheDocument()
  first.unmount()
  vi.mocked(getMemberHistory).mockResolvedValueOnce({ ok: false, error: 'x' })
  render(<MemberHistory userId="u1" refreshOn={null} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load history.')
})
