import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import DisputeRow from './DisputeRow'
import { settleDispute, setDisputeCounts, setDisputeFault } from '@/lib/actions/adminSafety'
import { makeDispute } from './disputeFixture'

vi.mock('@/lib/actions/adminSafety', () => ({ settleDispute: vi.fn(), setDisputeCounts: vi.fn(), setDisputeFault: vi.fn() }))

const show = (over: Parameters<typeof makeDispute>[0] = {}, props: Partial<React.ComponentProps<typeof DisputeRow>> = {}) =>
  render(<DisputeRow dispute={makeDispute(over)} context="admin-tab" onChanged={vi.fn()} {...props} />)
const blame = (name: string) => fireEvent.click(screen.getByRole('radio', { name }))
const buttons = () => screen.queryAllByRole('button').map(b => b.textContent)
const settled = { status: 'resolved' as const, resolvedAt: '2026-08-02T00:00:00.000Z' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(settleDispute).mockResolvedValue({ ok: true })
  vi.mocked(setDisputeCounts).mockResolvedValue({ ok: true })
  vi.mocked(setDisputeFault).mockResolvedValue({ ok: true })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('settling', () => {
  it.each([
    ['Complete: pay the seller', 'completed', /^Pay Sam 3 credits from Alex\?/],
    ["Cancel: release the buyer's credits", 'cancelled', /^Release Alex's 3 credits and cancel the exchange with Sam\?/],
    ['Dismiss', 'dismissed', /^Dismiss this dispute\? The exchange between Alex and Sam for 3 credits carries on\./],
  ])('%s asks first, naming both people and the credits', async (label, outcome, question) => {
    const onChanged = vi.fn()
    show({}, { onChanged })
    blame('Sam (seller)')
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(vi.mocked(window.confirm).mock.calls[0][0]).toMatch(question)
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(settleDispute).toHaveBeenCalledWith('d1', outcome, 'seller', '')
  })

  it('says one credit for one book, and does nothing when declined', () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    show({ bookCount: 1 })
    blame('No one')
    fireEvent.click(screen.getByRole('button', { name: 'Complete: pay the seller' }))
    expect(vi.mocked(window.confirm).mock.calls[0][0]).toMatch(/^Pay Sam 1 credit from Alex\?/)
    expect(settleDispute).not.toHaveBeenCalled()
  })

  it('warns that dismissing pays the seller when both marked pickup', () => {
    show({ buyerPickedUpAt: '2026-08-01T00:00:00Z', sellerPickedUpAt: '2026-08-01T00:00:00Z' })
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(vi.mocked(window.confirm).mock.calls[0][0]).toMatch(/Both marked pickup, so it will complete and pay Sam 3 credits\./)
  })

  it('leaves out Dismiss when they cannot finish, and says why', () => {
    const { container } = show({ canDismiss: false, stuckBecause: ['Alex blocked Sam', 'Sam is suspended'] })
    expect(buttons()).toEqual(['View chat', 'Complete: pay the seller', "Cancel: release the buyer's credits"])
    expect(container.textContent).toContain('Alex blocked Sam · Sam is suspended')
  })

  it('offers only Close and Dismiss when no credits are undecided', async () => {
    show({ exchangeStatus: 'completed' })
    expect(buttons()).toEqual(['View chat', 'Close', 'Dismiss'])
    blame('No one')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(settleDispute).toHaveBeenCalledWith('d1', 'closed', 'none', ''))
  })

  it.each([
    ['refused', () => vi.mocked(settleDispute).mockResolvedValue({ ok: false, error: 'Already settled.' }), 'Already settled.'],
    ['lost connection', () => vi.mocked(settleDispute).mockRejectedValue(new Error('x')), 'Something went wrong.'],
  ])('shows an error and can be tried again (%s)', async (_n, setup, text) => {
    setup()
    const onChanged = vi.fn()
    show({}, { onChanged })
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(onChanged).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Dismiss' })).toBeEnabled())
  })
})

describe('what it shows', () => {
  it.each([
    [{ ...settled, outcome: 'completed' as const }, 'Completed: seller paid'],
    [{ ...settled, outcome: 'cancelled' as const }, 'Cancelled: credits released'],
    [{ ...settled, outcome: 'closed' as const }, 'Closed'],
    [{ ...settled, outcome: null }, 'Resolved'],
    [{ ...settled, status: 'unresolved' as const, outcome: null }, 'Unresolved'],
  ])('labels a settled one and offers only the count switch', async (over, label) => {
    const { container } = show(over)
    expect(container.textContent).toContain(label)
    expect(buttons()).toEqual(['View chat', 'Save fault'])
    fireEvent.click(screen.getByLabelText("Don't count this as a complaint"))
    await waitFor(() => expect(setDisputeCounts).toHaveBeenCalledWith('d1', false))
  })

  it('has no switch on a dismissed one, which never counts', () => {
    const { container } = show({ ...settled, outcome: 'dismissed', counts: false })
    expect(container.textContent).toContain('Dismissed')
    expect(screen.queryByLabelText("Don't count this as a complaint")).toBeNull()
  })

  it('says who blocked whom, or who was suspended', () => {
    expect(show({ source: 'block' }).container.textContent).toContain('Blocked during exchange · Alex blocked Sam')
    expect(show({ source: 'suspend', reporterId: null }).container.textContent).toContain('Member suspended · Sam')
  })

  it('shows who marked pickup', () => {
    const { container } = show({ buyerPickedUpAt: '2026-08-03T12:00:00.000Z' })
    expect(container.textContent).toMatch(/Picked up: Alex \(buyer\) .*2026 · Sam \(seller\) not marked/)
  })

  it('messages either side from the tab, but not a deleted member or from the user card', () => {
    const onOpenChat = vi.fn()
    const first = show({}, { onOpenChat })
    expect(first.container.textContent).toContain('Reported by Alex against Sam')
    fireEvent.click(screen.getByText('💬 Message buyer'))
    fireEvent.click(screen.getByText('💬 Message seller'))
    expect(onOpenChat.mock.calls).toEqual([['u1'], ['u2']])
    first.unmount()
    const gone = show({ buyerName: 'Deleted user' }, { onOpenChat })
    expect(screen.queryByText('💬 Message buyer')).toBeNull()
    gone.unmount()
    const card = show({}, { context: 'user-card', cardUserId: 'u2' })
    expect(card.container.textContent).toContain('Filed against this user')
    expect(screen.queryByText('💬 Message seller')).toBeNull()
  })
})

it('offers the chat on open and settled disputes', () => {
  show()
  expect(buttons()).toContain('View chat')
  show(settled)
  expect(buttons().filter(b => b === 'View chat')).toHaveLength(2)
})

describe('who was at fault', () => {
  it('must be chosen before settling, and the question repeats it', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Complete: pay the seller' }))
    expect(await screen.findByText('Choose who was at fault first.')).toBeInTheDocument()
    expect(settleDispute).not.toHaveBeenCalled()
    blame('Both')
    fireEvent.change(screen.getByLabelText('Private note'), { target: { value: 'Neither replied' } })
    fireEvent.click(screen.getByRole('button', { name: 'Complete: pay the seller' }))
    expect(vi.mocked(window.confirm).mock.calls[0][0]).toMatch(/At fault: both\./)
    await waitFor(() => expect(settleDispute).toHaveBeenCalledWith('d1', 'completed', 'both', 'Neither replied'))
  })

  it('means no one when a dispute is dismissed without choosing', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    await waitFor(() => expect(settleDispute).toHaveBeenCalledWith('d1', 'dismissed', 'none', ''))
  })

  it('can be added to an old dispute or changed later', async () => {
    const onChanged = vi.fn()
    show({ ...settled, fault: 'seller', faultNote: 'No book' }, { onChanged })
    expect(screen.getByRole('radio', { name: 'Sam (seller)' })).toBeChecked()
    expect(screen.getByLabelText('Private note')).toHaveValue('No book')
    expect(screen.getByRole('button', { name: 'Save fault' })).toBeDisabled()
    blame('Alex (buyer)')
    fireEvent.click(screen.getByRole('button', { name: 'Save fault' }))
    await waitFor(() => expect(setDisputeFault).toHaveBeenCalledWith('d1', 'buyer', 'No book'))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')
    blame('Both')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('does not say Saved when saving failed, and keeps what was picked', async () => {
    vi.mocked(setDisputeFault).mockResolvedValue({ ok: false, error: 'Nope.' })
    show({ ...settled, fault: 'seller' })
    blame('Both')
    fireEvent.click(screen.getByRole('button', { name: 'Save fault' }))
    expect(await screen.findByText('Nope.')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByRole('radio', { name: 'Both' })).toBeChecked()
  })

  it('says an open dispute saves it when settled, with no button of its own', () => {
    const { container, unmount } = show()
    expect(container.textContent).toContain('This is saved when you settle the dispute below.')
    expect(screen.queryByRole('button', { name: 'Save fault' })).toBeNull()
    unmount()
    expect(show(settled).container.textContent).not.toContain('This is saved when')
  })

  it('needs a choice, not just a note, before it can save', () => {
    show(settled)
    fireEvent.change(screen.getByLabelText('Private note'), { target: { value: 'x' } })
    expect(screen.getByRole('button', { name: 'Save fault' })).toBeDisabled()
  })

  it('shows an undecided old dispute with nothing chosen', () => {
    show(settled)
    for (const r of screen.getAllByRole('radio')) expect(r).not.toBeChecked()
  })
})
