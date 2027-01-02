import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import ReportsAdminTab from './ReportsAdminTab'
import { changeReportResult, closeReport, markReportsRead, setSuspended, takeDownListing } from '@/lib/actions/adminSafety'
import { adminDeleteReview } from '@/lib/actions/reviews'
import type { AdminReport } from '@/lib/reports/types'

vi.mock('@/lib/actions/adminSafety', () => ({ changeReportResult: vi.fn(), closeReport: vi.fn(), markReportsRead: vi.fn(), setSuspended: vi.fn(), takeDownListing: vi.fn() }))
vi.mock('@/lib/actions/reviews', () => ({ adminDeleteReview: vi.fn() }))

const report = (over: Partial<AdminReport> = {}): AdminReport => ({
  id: 'r1', kind: 'member', targetId: 't1', reason: 'scam', note: 'Watch out', snapshot: {}, status: 'open',
  createdAt: '2026-12-01T00:00:00Z', adminReadAt: '2026-12-01T00:00:00Z',
  reporterId: 'u1', reporterName: 'Alex', reportedId: 'u2', reportedName: 'Sam', reportedSuspended: false, ...over,
})
const show = (reports: AdminReport[], props = {}) =>
  render(<ReportsAdminTab reports={reports} loaded onChanged={vi.fn()} onOpenChat={vi.fn()} {...props} />)
const buttons = () => screen.getAllByRole('button').map(b => b.textContent).slice(2) // after Active / History
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  vi.clearAllMocks()
  for (const f of [closeReport, markReportsRead, setSuspended, takeDownListing, adminDeleteReview]) vi.mocked(f as any).mockResolvedValue({ ok: true })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  vi.spyOn(window, 'prompt').mockReturnValue('Threatened people')
})

describe('reports tab', () => {
  it('keeps closed reports in History', () => {
    const { container } = show([report(), report({ id: 'r2', status: 'dismissed', note: 'Old one' }), report({ id: 'r3', status: 'actioned', note: 'Done one' })])
    expect(container.textContent).toContain('Watch out')
    expect(container.textContent).not.toContain('Old one')
    press('History')
    expect(container.textContent).toContain('Old one')
    expect(container.textContent).toContain('Dismissed')
    expect(container.textContent).toContain('Action taken')
    expect(container.textContent).not.toContain('Watch out')
  })

  it('marks new ones read once shown', async () => {
    const onChanged = vi.fn()
    show([report({ adminReadAt: null }), report({ id: 'r2' })], { onChanged })
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(markReportsRead).toHaveBeenCalledWith(['r1'])
  })

  it('says when there are none, or still loading', () => {
    show([]); expect(screen.getByText('No active reports.')).toBeInTheDocument()
    show([], { loaded: false }); expect(screen.getByText('Loading reports...')).toBeInTheDocument()
  })

  it('says who, about whom and why', () => {
    expect(show([report()]).container.textContent).toContain('Alex reported Sam (member)')
    expect(screen.getByText('Scam or dishonest')).toBeInTheDocument()
  })
})

describe('the saved copy', () => {
  it('shows a chat with names', () => {
    const { container } = show([report({ kind: 'chat', snapshot: { messages: [
      { sender: 'reported', body: 'pay me first', at: '2026-12-01T00:00:00Z' }, { sender: 'reporter', body: 'no', at: '2026-12-01T00:01:00Z' }] } })])
    expect(container.textContent).toContain('Sam: pay me first')
    expect(container.textContent).toContain('Alex: no')
  })
  it('shows a listing with photos', () => {
    const { container } = show([report({ kind: 'listing', snapshot: { title: 'Emma', author: 'Austen', description: 'rude words', bundle_name: null, photos: ['https://x.test/a.jpg'] } })])
    expect(container.textContent).toContain('Emma by Austen')
    expect(container.textContent).toContain('rude words')
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://x.test/a.jpg')
  })
  it('shows a review', () => {
    expect(show([report({ kind: 'review', snapshot: { rating: 1, text: 'awful person' } })]).container.textContent).toContain('1 of 5 stars: awful person')
  })
})

describe('actions', () => {
  const always = ['Suspend member', '💬 Message reporter', '💬 Message reported member', 'Close: action taken', 'Dismiss']
  it.each([
    ['member', always], ['chat', ['View chat', ...always]],
    ['listing', ['Take down listing', ...always]], ['review', ['Delete review', ...always]],
  ] as const)('offers only what applies to a %s', (kind, expected) => {
    show([report({ kind })])
    expect(buttons()).toEqual(expected)
  })

  it('takes down the listing and deletes the review after asking', async () => {
    const first = show([report({ kind: 'listing' })])
    press('Take down listing')
    expect(await screen.findByText('Listing taken down.')).toBeInTheDocument()
    expect(takeDownListing).toHaveBeenCalledWith('t1')
    first.unmount()
    show([report({ kind: 'review' })])
    press('Delete review')
    expect(await screen.findByText('Review deleted.')).toBeInTheDocument()
    expect(adminDeleteReview).toHaveBeenCalledWith('t1')
    expect(window.confirm).toHaveBeenCalledTimes(2)
  })

  it('asks for a reason before suspending', async () => {
    show([report()])
    vi.mocked(window.prompt).mockReturnValueOnce(null)
    press('Suspend member')
    expect(setSuspended).not.toHaveBeenCalled()
    vi.mocked(window.prompt).mockReturnValueOnce('  ')
    press('Suspend member')
    expect(await screen.findByText('Please give a reason.')).toBeInTheDocument()
    expect(setSuspended).not.toHaveBeenCalled()
    press('Suspend member')
    await waitFor(() => expect(setSuspended).toHaveBeenCalledWith('u2', true, 'Threatened people'))
  })

  it('does not offer to suspend someone already suspended', () => {
    const { container } = show([report({ reportedSuspended: true })])
    expect(buttons()).not.toContain('Suspend member')
    expect(container.textContent).toContain('Suspended')
  })

  it('closes and dismisses', async () => {
    show([report()])
    press('Close: action taken')
    await waitFor(() => expect(closeReport).toHaveBeenCalledWith('r1', 'actioned'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dismiss' })).toBeEnabled())
    press('Dismiss')
    await waitFor(() => expect(closeReport).toHaveBeenCalledWith('r1', 'dismissed'))
  })

  it.each([['actioned', 'Change to dismissed', 'dismissed'], ['dismissed', 'Change to action taken', 'actioned']] as const)(
    'lets a closed report be changed (%s)', async (status, label, to) => {
      vi.mocked(changeReportResult).mockResolvedValue({ ok: true })
      show([report({ status })])
      press('History')
      press(label)
      await waitFor(() => expect(changeReportResult).toHaveBeenCalledWith('r1', to))
    })

  it('cannot message or suspend a deleted member', () => {
    const { container } = show([report({ reportedName: 'Deleted user' })])
    expect(container.textContent).toContain('Alex reported Deleted user')
    expect(buttons()).toEqual(['💬 Message reporter', 'Close: action taken', 'Dismiss'])
  })

  it('shows why an action failed', async () => {
    vi.mocked(takeDownListing).mockResolvedValue({ ok: false, error: 'This book is in a confirmed exchange. Settle that first.' })
    show([report({ kind: 'listing' })])
    press('Take down listing')
    expect(await screen.findByText(/Settle that first/)).toBeInTheDocument()
  })
})
