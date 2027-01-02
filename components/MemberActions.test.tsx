import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import MemberActions from './MemberActions'
import * as safety from '@/lib/actions/safety'

const router = { refresh: vi.fn(), push: vi.fn() }
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('@/lib/actions/safety', () => ({
  reportContent: vi.fn(), blockMember: vi.fn(), unblockMember: vi.fn(), getBlockPreview: vi.fn(),
}))

const show = (over: Partial<React.ComponentProps<typeof MemberActions>> = {}) =>
  render(<MemberActions kind="chat" targetId="c1" memberId="u2" memberName="Sally" {...over} />)
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

// Block waits until it can say what blocking will do.
const clickBlock = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Block Sally' })).toBeEnabled())
  click('Block Sally')
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(safety.reportContent).mockResolvedValue({ ok: true })
  vi.mocked(safety.blockMember).mockResolvedValue({ ok: true })
  vi.mocked(safety.getBlockPreview).mockResolvedValue({ requested: 0, confirmed: 0 })
})

describe('Report', () => {
  it('sends the chosen reason and note, then says thanks', async () => {
    show()
    click('Report')
    expect(screen.getAllByRole('radio').map(r => r.parentElement!.textContent)).toEqual([
      'Harassment or threats', 'Offensive content', 'Scam or dishonest', "Didn't show up", 'Something else'])
    fireEvent.click(screen.getByLabelText('Scam or dishonest'))
    fireEvent.change(screen.getByLabelText(/Anything else/), { target: { value: 'Fake listing' } })
    click('Send report')
    await screen.findByText("Thanks. We'll take a look. They won't be told who reported them.")
    expect(safety.reportContent).toHaveBeenCalledWith({ kind: 'chat', targetId: 'c1', reason: 'scam', note: 'Fake listing' })
    expect(safety.blockMember).not.toHaveBeenCalled()
  })

  it('needs a reason, and a note for Something else', () => {
    show()
    click('Report')
    click('Send report')
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose a reason.')
    fireEvent.click(screen.getByLabelText('Something else'))
    click('Send report')
    expect(screen.getByRole('alert')).toHaveTextContent('Please tell us what happened.')
    expect(safety.reportContent).not.toHaveBeenCalled()
  })

  it('also blocks when ticked, after the report is in', async () => {
    show()
    click('Report')
    fireEvent.click(screen.getByLabelText("Didn't show up"))
    fireEvent.click(screen.getByLabelText('Also block Sally'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled())
    click('Send report')
    await screen.findByText(/Thanks\./)
    expect(safety.blockMember).toHaveBeenCalledWith('u2')
  })

  it('says so when the report went in but the block did not', async () => {
    vi.mocked(safety.blockMember).mockResolvedValue({ ok: false, error: 'Could not block this member. Please try again.' })
    show()
    click('Report')
    fireEvent.click(screen.getByLabelText('Offensive content'))
    fireEvent.click(screen.getByLabelText('Also block Sally'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send report' })).toBeEnabled())
    click('Send report')
    await screen.findByText(/Thanks\./)
    expect(screen.getByRole('alert')).toHaveTextContent('Could not block this member. Please try again.')
  })

  it('keeps what was typed when sending fails', async () => {
    vi.mocked(safety.reportContent).mockResolvedValue({ ok: false, error: 'Could not send your report. Please try again.' })
    show()
    click('Report')
    fireEvent.click(screen.getByLabelText('Something else'))
    fireEvent.change(screen.getByLabelText(/Anything else/), { target: { value: 'My long story' } })
    click('Send report')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not send your report')
    expect(screen.getByLabelText(/Anything else/)).toHaveValue('My long story')
  })

  it('points to Dispute only for an unfinished exchange', () => {
    const { unmount } = show()
    click('Report')
    expect(screen.queryByRole('link', { name: 'open a dispute' })).toBeNull()
    unmount()
    show({ disputeHref: '/profile?tab=exchanges' })
    click('Report')
    expect(screen.getByRole('link', { name: 'open a dispute' })).toHaveAttribute('href', '/profile?tab=exchanges')
  })
})

describe('Block', () => {
  it('explains what happens to exchanges between them, then blocks', async () => {
    vi.mocked(safety.getBlockPreview).mockResolvedValue({ requested: 1, confirmed: 1 })
    show()
    click('Block')
    await screen.findByText('1 request between you will be cancelled.')
    expect(screen.getByText('1 confirmed exchange will go to our team to settle. Credits stay on hold until then.')).toBeInTheDocument()
    await clickBlock()
    await screen.findByText(/You blocked Sally/)
    expect(safety.blockMember).toHaveBeenCalledWith('u2')
    click('Done')
    expect(router.refresh).toHaveBeenCalled()
  })

  it('uses plurals, and says nothing about exchanges when there are none', async () => {
    vi.mocked(safety.getBlockPreview).mockResolvedValue({ requested: 2, confirmed: 0 })
    show()
    click('Block')
    await screen.findByText('2 requests between you will be cancelled.')
    expect(screen.queryByText(/confirmed exchange/)).toBeNull()
  })

  it('leaves a listing page afterwards, because the book is now hidden', async () => {
    show({ kind: 'listing' })
    click('Block'); await clickBlock()
    await screen.findByText(/You blocked Sally/)
    click('Done')
    expect(router.push).toHaveBeenCalledWith('/listings')
  })

  it('shows why it failed and stays open', async () => {
    vi.mocked(safety.blockMember).mockResolvedValue({ ok: false, error: "You can't block this member." })
    show()
    click('Block'); await clickBlock()
    expect(await screen.findByRole('alert')).toHaveTextContent("You can't block this member.")
  })

  it('cannot be tapped twice', async () => {
    vi.mocked(safety.blockMember).mockReturnValue(new Promise(() => {}))
    show()
    click('Block'); await clickBlock()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Blocking…' })).toBeDisabled())
  })

  it('is left out when they are already blocked', () => {
    show({ canBlock: false })
    expect(screen.queryByRole('button', { name: 'Block' })).toBeNull()
    click('Report')
    expect(screen.queryByLabelText('Also block Sally')).toBeNull()
  })

  it('waits for what it will do before allowing it', () => {
    vi.mocked(safety.getBlockPreview).mockReturnValue(new Promise(() => {}))
    show()
    click('Block')
    expect(screen.getByRole('button', { name: 'Block Sally' })).toBeDisabled()
  })

  it.each([
    ['fails', () => vi.mocked(safety.getBlockPreview).mockResolvedValue(null)],
    ['loses connection', () => vi.mocked(safety.getBlockPreview).mockRejectedValue(new Error('x'))],
  ])('gives the general warning when the check %s, and can still block', async (_n, setup) => {
    setup()
    show()
    click('Block')
    expect(await screen.findByText(/a confirmed exchange will go to our team to settle/)).toBeInTheDocument()
    await clickBlock()
    await screen.findByText(/You blocked Sally/)
  })

  it('stops waiting after five seconds, so blocking is never stuck', () => {
    vi.useFakeTimers()
    try {
      vi.mocked(safety.getBlockPreview).mockReturnValue(new Promise(() => {}))
      show()
      click('Block')
      act(() => { vi.advanceTimersByTime(5000) })
      expect(screen.getByRole('button', { name: 'Block Sally' })).toBeEnabled()
    } finally { vi.useRealTimers() }
  })
})
