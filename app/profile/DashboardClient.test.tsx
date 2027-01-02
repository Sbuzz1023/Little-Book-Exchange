import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import DashboardClient from './DashboardClient'
import { createClient } from '@/lib/supabase/client'

vi.mock('@/lib/actions/safety', () => ({
  reportContent: vi.fn(), blockMember: vi.fn(), unblockMember: vi.fn(),
  getBlockPreview: vi.fn(async () => ({ requested: 0, confirmed: 0 })),
}))
vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(),
}))

// DashboardClient calls router.refresh() after a successful phone verification
// so the server-rendered profile (and the bonus card) update in-session.
const refreshMock = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
  // Next keeps useSearchParams in sync with history.replaceState; read the
  // live URL so tests see the same.
  useSearchParams: () => new URLSearchParams(window.location.search),
}))

// openTab records the open tab in the URL, and jsdom's URL persists between
// tests — start every test from a clean /profile.
beforeEach(() => {
  window.history.replaceState(null, '', '/profile')
})

const baseProps = {
  profile: { id: 'me', username: 'me', city: 'Chicago', state: 'IL' },
  listings: [],
  savedListings: [],
  tbrEntries: [
    { id: 'tbr-1', title: 'Dune', author: '', city: '', state: '', match: { id: 'listing-1', title: 'Dune' } },
  ],
  transactions: [],
  updateAction: vi.fn(() => Promise.resolve()),
  updateListingStatus: vi.fn(() => Promise.resolve()),
  markPickedUp: vi.fn(() => Promise.resolve()),
  fileDispute: vi.fn(() => Promise.resolve({ ok: true })),
  hideExchangeHistory: vi.fn(() => Promise.resolve()),
  submitReview: vi.fn(() => Promise.resolve({ ok: true })),
  confirmExchange: vi.fn(() => Promise.resolve()),
  cancelPurchase: vi.fn(() => Promise.resolve()),
  denyPurchase: vi.fn(() => Promise.resolve()),
  removeSavedListing: vi.fn(() => Promise.resolve()),
  moveSavedListingToTbr: vi.fn(() => Promise.resolve()),
  addTbrEntry: vi.fn(() => Promise.resolve()),
  removeTbrEntry: vi.fn(() => Promise.resolve()),
  isDemo: false,
  unreadCounts: { total: 2, exchanges: 1, tbr: 1, messages: 0 },
  unreadEntityIds: { message: [] as string[], decisionOrPickup: [] as string[], tbrMatch: ['tbr-1'] },
  resendEmailConfirmation: vi.fn(() => Promise.resolve({ ok: true })),
  sendPhoneOtp: vi.fn(() => Promise.resolve({ ok: true })),
  verifyPhoneOtp: vi.fn(() => Promise.resolve({ ok: true })),
}

const pendingExchange = {
  id: 'convo-1', listing_id: 'listing-1', buyer_id: 'them', seller_id: 'me',
  created_at: '2026-07-14T00:00:00.000Z',
  exchange_status: 'requested' as const, completed_at: null, buyer_hidden: false, seller_hidden: false,
  sellerRating: null, reviewed: false,
  listings: { title: 'Dune', author: 'Frank Herbert' },
  buyer: { name: 'Neighbor' }, seller: { name: 'Me' },
  messages: [],
}

describe('DashboardClient — notification badges and highlighting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the tbr unread count as a badge on the TBR tab', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" />)
    // Note: screen.getByText('To Be Read') is ambiguous here — the active-tab section
    // heading (<h2>) also renders the exact text "To Be Read" when the TBR tab is active,
    // independent of this task's changes. getByRole disambiguates to just the tab button.
    const tbrButton = screen.getByRole('button', { name: /To Be Read/ })
    expect(tbrButton.textContent).toContain('1')
  })

  it("pre-fills the TBR form's City and State from the user's profile", () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" />)
    expect(container.querySelector('form input[name="city"]')).toHaveValue('Chicago')
    expect(container.querySelector('form select[name="state"]')).toHaveValue('IL')
  })

  it('offers a state dropdown (not free text) on the TBR add form, with an "Any state" option', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" />)
    // The TBR add form's state field is the only <select> rendered on this tab.
    expect(screen.getByRole('combobox')).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Any state' })).toHaveValue('')
    expect(screen.getByRole('option', { name: 'IL — Illinois' })).toBeInTheDocument()
  })

  it('renders an unread TBR match as an attention card with a status label and See listing link', () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" />)
    expect(screen.getByText('NEW MATCH NEARBY')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See listing' })).toHaveAttribute('href', '/listings/listing-1')
    expect(container.querySelector('.dash-tbr-card.is-attention')).not.toBeNull()
  })

  it('renders a read TBR entry as a plain card with title, author, "City, ST" and a Delete control', () => {
    const entry = { id: 'tbr-2', title: 'Emma', author: 'Jane Austen', city: 'Chicago', state: 'IL', match: null }
    const { container } = render(
      <DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" tbrEntries={[entry] as any}
        unreadEntityIds={{ ...baseProps.unreadEntityIds, tbrMatch: [] }} />
    )
    expect(screen.getByText('Emma')).toBeInTheDocument()
    expect(screen.getByText('Jane Austen')).toBeInTheDocument()
    expect(screen.getByText('Chicago, IL')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(screen.queryByText('NEW MATCH NEARBY')).toBeNull()
    expect(container.querySelector('.is-attention')).toBeNull()
    expect(screen.queryByRole('link', { name: 'See listing' })).toBeNull()
  })

  it("shows It's available! beside the See listing link only on entries with a match", () => {
    const entries = [
      { id: 'a', title: 'Alpha', author: '', city: '', state: '', match: null },
      { id: 'b', title: 'Bravo', author: '', city: '', state: '', match: { id: 'l-b', title: 'Bravo' } },
    ]
    const { container } = render(
      <DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" tbrEntries={entries as any}
        unreadEntityIds={{ ...baseProps.unreadEntityIds, tbrMatch: [] }} />
    )
    expect(screen.getAllByText("It's available!")).toHaveLength(1)
    const link = screen.getByRole('link', { name: 'See listing' })
    expect(link.parentElement).toContainElement(screen.getByText("It's available!"))
    const cardA = screen.getByText('Alpha').closest('.dash-tbr-card')!
    expect(within(cardA as HTMLElement).queryByText("It's available!")).toBeNull()
    expect(container.querySelectorAll('.dash-tbr-card')).toHaveLength(2)
  })

  it('bumps entries with a matching listing to the top, keeping relative order within each group', () => {
    const mk = (id: string, title: string, match: any) => ({ id, title, author: '', city: '', state: '', match })
    const entries = [
      mk('a', 'A-nomatch', null),
      mk('b', 'B-match', { id: 'l-b', title: 'B' }),
      mk('c', 'C-nomatch', null),
      mk('d', 'D-match', { id: 'l-d', title: 'D' }),
    ]
    const { container } = render(
      <DashboardClient {...baseProps} exchanges={[]} defaultTab="tbr" tbrEntries={entries as any}
        unreadEntityIds={{ ...baseProps.unreadEntityIds, tbrMatch: [] }} />
    )
    const titles = Array.from(container.querySelectorAll('.dash-tbr-title')).map(n => n.textContent)
    expect(titles).toEqual(['B-match', 'D-match', 'A-nomatch', 'C-nomatch'])
  })

  it('shows the exchanges unread count as a badge on the Exchanges tab', () => {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} defaultTab="listings" />)
    const exchangesButton = screen.getByText('Exchanges').closest('button')!
    expect(exchangesButton.textContent).toContain('1')
  })

  it('shows no badge on a tab with zero unread', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} unreadCounts={{ ...baseProps.unreadCounts, messages: 0 }} defaultTab="listings" />)
    const messagesButton = screen.getByText('Messages').closest('button')!
    expect(messagesButton.querySelector('[data-testid="tab-badge"]')).toBeNull()
  })

  it('shows a badge on the Wallet tab when onboarding_bonus_claimed is false', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} profile={{ ...baseProps.profile, onboarding_bonus_claimed: false }} defaultTab="listings" />)
    const walletButton = screen.getByText('Wallet').closest('button')!
    expect(walletButton.querySelector('[data-testid="tab-badge"]')).not.toBeNull()
    expect(walletButton.textContent).toContain('1')
  })

  it('shows no badge on the Wallet tab when onboarding_bonus_claimed is true', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} profile={{ ...baseProps.profile, onboarding_bonus_claimed: true }} defaultTab="listings" />)
    const walletButton = screen.getByText('Wallet').closest('button')!
    expect(walletButton.querySelector('[data-testid="tab-badge"]')).toBeNull()
  })

  it('highlights a seller\'s pending purchase request row', () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} defaultTab="exchanges" />)
    const highlighted = container.querySelector('[data-testid="exchange-row-highlighted"]')
    expect(highlighted).not.toBeNull()
    expect(highlighted?.textContent).toContain('Dune')
  })

  it('shows each book in the Sold section as its own card', () => {
    const second = { ...pendingExchange, id: 'convo-9', listing_id: 'listing-9', exchange_status: 'confirmed' as const, listings: { title: 'Emma', author: 'Jane Austen' } }
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange, second]} defaultTab="exchanges" />)
    const sold = screen.getByRole('region', { name: 'Sold / Requested · 2' })
    expect(within(sold).getAllByRole('article').map(c => c.getAttribute('aria-label'))).toEqual(['Dune', 'Emma'])
    expect(screen.getByRole('region', { name: 'Bought / Requested · 0' })).toBeInTheDocument()
  })

  it('shows the exchange status as a plain text label above the title, not a pill or button', () => {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} defaultTab="exchanges" />)
    const card = screen.getByRole('article', { name: 'Dune' })
    const status = within(card).getByTestId('exchange-status')
    expect(status).toHaveTextContent('Needs your OK')
    expect(status.tagName).toBe('P')
    expect(status.compareDocumentPosition(within(card).getByText('Dune')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('labels each status in plain words for buyer and seller', () => {
    const cases: [string, 'seller' | 'buyer', string][] = [
      ['requested', 'buyer', 'Waiting on seller'],
      ['confirmed', 'buyer', 'Ready for pickup'],
    ]
    for (const [status, role, label] of cases) {
      const ex = { ...pendingExchange, exchange_status: status as any, ...(role === 'buyer' ? { buyer_id: 'me', seller_id: 'them' } : {}) }
      const { unmount } = render(<DashboardClient {...baseProps} exchanges={[ex]} defaultTab="exchanges" />)
      expect(screen.getByTestId('exchange-status')).toHaveTextContent(label)
      unmount()
    }
  })

  it('does not highlight a confirmed exchange row', () => {
    const confirmed = { ...pendingExchange, exchange_status: 'confirmed' as const }
    const { container } = render(<DashboardClient {...baseProps} exchanges={[confirmed]} defaultTab="exchanges" />)
    expect(container.querySelector('[data-testid="exchange-row-highlighted"]')).toBeNull()
  })

  it('marks purchase_decision/pickup notifications read when the Exchanges tab is opened', () => {
    // Mock chain supports both `.eq().eq()` (tbr path) and `.eq().in()` (exchanges path)
    // shapes markTabRead can call — mockReturnThis() alone would leave `.in` undefined.
    const update = vi.fn(() => ({ eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis() }))
    vi.mocked(createClient).mockReturnValue({ from: vi.fn(() => ({ update })) } as any)

    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} unreadEntityIds={{ ...baseProps.unreadEntityIds, decisionOrPickup: ['convo-2'] }} defaultTab="listings" />)
    fireEvent.click(screen.getByText('Exchanges').closest('button')!)
    expect(update).toHaveBeenCalledWith({ read: true })
  })

  it('does not call Supabase to mark read in demo mode', () => {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} isDemo={true} unreadEntityIds={{ ...baseProps.unreadEntityIds, decisionOrPickup: ['convo-2'] }} defaultTab="listings" />)
    fireEvent.click(screen.getByText('Exchanges').closest('button')!)
    expect(createClient).not.toHaveBeenCalled()
  })

  it('refreshes the page after marking Exchanges notifications read, so the badge actually clears', async () => {
    const update = vi.fn(() => ({ eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis() }))
    vi.mocked(createClient).mockReturnValue({ from: vi.fn(() => ({ update })) } as any)

    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} unreadEntityIds={{ ...baseProps.unreadEntityIds, decisionOrPickup: ['convo-2'] }} defaultTab="listings" />)
    fireEvent.click(screen.getByText('Exchanges').closest('button')!)
    await waitFor(() => expect(refreshMock).toHaveBeenCalled())
  })

  it('refreshes the page after marking TBR notifications read, so the badge actually clears', async () => {
    const update = vi.fn(() => ({ eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis() }))
    vi.mocked(createClient).mockReturnValue({ from: vi.fn(() => ({ update })) } as any)

    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="listings" />)
    fireEvent.click(screen.getByText('To Be Read').closest('button')!)
    await waitFor(() => expect(refreshMock).toHaveBeenCalled())
  })

  it('does not refresh when opening a tab with nothing unread to mark', () => {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} unreadEntityIds={{ ...baseProps.unreadEntityIds, decisionOrPickup: [] }} defaultTab="listings" />)
    fireEvent.click(screen.getByText('Exchanges').closest('button')!)
    expect(refreshMock).not.toHaveBeenCalled()
  })

  it('excludes a declined exchange from the active Sold/Bought lists, moving it to History instead', () => {
    const declined = { ...pendingExchange, exchange_status: 'declined' as const }
    const { container } = render(<DashboardClient {...baseProps} exchanges={[declined]} defaultTab="exchanges" />)
    expect(container.querySelector('[data-testid="exchange-row-highlighted"]')).toBeNull()
    expect(screen.getByRole('heading', { name: 'Sold / Requested · 0' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'History · 1' })).toBeInTheDocument()
  })

  it('excludes a plain message-only conversation (no purchase request) from Sold/Bought/History — it belongs only in Messages', () => {
    const messageOnly = { ...pendingExchange, exchange_status: 'none' as const }
    const { container } = render(<DashboardClient {...baseProps} exchanges={[messageOnly]} defaultTab="exchanges" />)
    expect(screen.getByRole('heading', { name: 'Sold / Requested · 0' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Bought / Requested · 0' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'History · 0' })).toBeInTheDocument()
  })

  it('resets to the conversation list when the Messages tab is clicked while a conversation is open', () => {
    render(
      <DashboardClient {...baseProps} isDemo={true} exchanges={[pendingExchange]} defaultTab="listings" initialConversationId="convo-1" />
    )
    expect(screen.queryByTestId('thread-title-back')).not.toBeNull()
    fireEvent.click(screen.getByText('Messages').closest('button')!)
    expect(screen.queryByTestId('thread-title-back')).toBeNull()
  })
})

describe('DashboardClient — dual pickup confirmation', () => {
  const confirmedExchange = {
    id: 'convo-2', listing_id: 'listing-2', buyer_id: 'them', seller_id: 'me',
    created_at: '2026-08-01T00:00:00.000Z',
    exchange_status: 'confirmed' as const, completed_at: null, buyer_hidden: false, seller_hidden: false,
    sellerRating: null, reviewed: false,
    seller_picked_up_at: null as string | null,
    buyer_picked_up_at: null as string | null,
    completion_type: null,
    hasOpenDispute: false,
    listings: { title: 'Dune', author: 'Frank Herbert' },
    buyer: { name: 'Neighbor' }, seller: { name: 'Me' },
    messages: [],
  }

  it("replaces Ready for Pick Up with a ready-by reminder on the seller's row", () => {
    const ex = { ...confirmedExchange, confirmed_pickup_mode: 'window' as const, confirmed_pickup_date: '2026-10-01', confirmed_pickup_time_start: '15:00', confirmed_pickup_time_end: '17:00' }
    render(<DashboardClient {...baseProps} exchanges={[ex]} defaultTab="exchanges" />)
    expect(screen.getByTestId('seller-pickup-reminder')).toHaveTextContent('Make sure your book is ready by Thu, Oct 1 at 3:00 PM.')
    expect(screen.queryByText(/Ready for Pick Up/)).not.toBeInTheDocument()
  })

  it('reminds a Ready-now seller to have the book ready', () => {
    const ex = { ...confirmedExchange, confirmed_pickup_mode: 'anytime' as const }
    render(<DashboardClient {...baseProps} exchanges={[ex]} defaultTab="exchanges" />)
    expect(screen.getByTestId('seller-pickup-reminder')).toHaveTextContent('Make sure your book is ready for pickup.')
    expect(screen.getByText(/has your contact info\./)).toHaveTextContent('Neighbor has your contact info.')
  })

  it('shows the seller their Mark Picked Up and Dispute buttons when neither party has confirmed', () => {
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    expect(screen.getByText('📦 Mark Picked Up')).toBeInTheDocument()
    expect(screen.getByText('🚩 Dispute')).toBeInTheDocument()
  })

  it('shows the buyer their I Got It and Dispute buttons when neither party has confirmed', () => {
    const asBuyer = { ...confirmedExchange, id: 'convo-3', buyer_id: 'me', seller_id: 'them' }
    render(<DashboardClient {...baseProps} exchanges={[asBuyer]} defaultTab="exchanges" />)
    expect(screen.getByText('📚 I Got It!')).toBeInTheDocument()
    expect(screen.getByText('🚩 Dispute')).toBeInTheDocument()
  })

  it("reminds the buyer to check the book's condition right by the I Got It button", () => {
    const asBuyer = { ...confirmedExchange, id: 'convo-3', buyer_id: 'me', seller_id: 'them' }
    render(<DashboardClient {...baseProps} exchanges={[asBuyer]} defaultTab="exchanges" />)
    expect(screen.getByText(/Check the book's condition before confirming/)).toBeInTheDocument()
  })

  it('does not show the buyer reminder on the seller side', () => {
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    expect(screen.queryByText(/Check the book's condition before confirming/)).not.toBeInTheDocument()
  })

  it('shows a waiting state instead of the button once the seller has confirmed', () => {
    const sellerConfirmed = { ...confirmedExchange, seller_picked_up_at: '2026-08-01T00:00:00.000Z' }
    render(<DashboardClient {...baseProps} exchanges={[sellerConfirmed]} defaultTab="exchanges" />)
    expect(screen.queryByText('📦 Mark Picked Up')).not.toBeInTheDocument()
    expect(screen.getByText(/You confirmed — waiting for/)).toBeInTheDocument()
  })

  it('shows a dispute-pending state instead of both buttons when there is an open dispute', () => {
    const disputed = { ...confirmedExchange, hasOpenDispute: true, disputeBy: 'other' as const }
    render(<DashboardClient {...baseProps} exchanges={[disputed]} defaultTab="exchanges" />)
    expect(screen.queryByText('📦 Mark Picked Up')).not.toBeInTheDocument()
    expect(screen.queryByText('🚩 Dispute')).not.toBeInTheDocument()
    expect(screen.getByTestId('exchange-status')).toHaveTextContent('Dispute under review')
    expect(screen.getByTestId('exchange-note')).toHaveTextContent('A dispute has been filed on this exchange.')
    expect(screen.queryByTestId('seller-pickup-reminder')).toBeNull()
  })

  it("puts the chat's closed note on the exchange card too", () => {
    const closed = { ...confirmedExchange, hasOpenDispute: true, disputeBy: 'other' as const, closedReason: 'unavailable' as const }
    render(<DashboardClient {...baseProps} exchanges={[closed]} defaultTab="exchanges" />)
    const note = screen.getByTestId('exchange-note')
    expect(note).toHaveTextContent("You can't message this member.")
    expect(note.textContent).not.toMatch(/blocked|suspended/i)
  })

  it('shows no note on an ordinary exchange', () => {
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    expect(screen.queryByTestId('exchange-note')).toBeNull()
  })

  it('opens the dispute popup and submits a message via fileDispute', async () => {
    const fileDispute = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" fileDispute={fileDispute} />)

    fireEvent.click(screen.getByText('🚩 Dispute'))
    const textarea = await screen.findByPlaceholderText(/describe the issue/i)
    fireEvent.change(textarea, { target: { value: 'The book was damaged.' } })
    fireEvent.click(screen.getByRole('button', { name: /Send to Admin/i }))

    await waitFor(() => expect(fileDispute).toHaveBeenCalled())
  })

  it('shows only a short confirmation after the dispute is sent, and Done closes it', async () => {
    const fileDispute = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" fileDispute={fileDispute} />)

    fireEvent.click(screen.getByText('🚩 Dispute'))
    const textarea = await screen.findByPlaceholderText(/describe the issue/i)
    fireEvent.change(textarea, { target: { value: 'The book was damaged.' } })
    fireEvent.click(screen.getByRole('button', { name: /Send to Admin/i }))

    expect(await screen.findByText('Sent ✓')).toBeInTheDocument()
    expect(screen.getByText('An admin will look into it. The exchange is paused until then.')).toBeInTheDocument()
    expect(screen.queryByText('Report an issue')).not.toBeInTheDocument()
    expect(screen.queryByText(/Tell us what's wrong/)).not.toBeInTheDocument()
    expect(screen.queryByText(/We've notified the admin team/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByText('Sent ✓')).not.toBeInTheDocument()
  })

  it('places the Dispute button in the header (top-right) area, not the action row, once both parties can act', () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    const header = container.querySelector('[data-testid="exchange-header-actions"]')
    const actionRow = container.querySelector('[data-testid="exchange-action-row"]')
    expect(header?.textContent).toContain('Dispute')
    expect(actionRow?.textContent).not.toContain('Dispute')
  })

  it('places the Message button in the action row, not the header, once both parties can act', () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    const header = container.querySelector('[data-testid="exchange-header-actions"]')
    const actionRow = container.querySelector('[data-testid="exchange-action-row"]')
    expect(actionRow?.textContent).toContain('Message')
    expect(header?.textContent).not.toContain('Message')
  })

  it('still shows the Message button on a requested exchange, where Dispute does not apply yet', () => {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} defaultTab="exchanges" />)
    expect(screen.getByText('💬 Message')).toBeInTheDocument()
    expect(screen.queryByText('🚩 Dispute')).not.toBeInTheDocument()
  })

  it("shows the buyer a Directions link to the confirmed address once the seller has confirmed", () => {
    const asBuyer = {
      ...confirmedExchange, id: 'convo-4', buyer_id: 'me', seller_id: 'them',
      confirmed_address: '555 Oak Ave', confirmed_address_unit: 'Unit 3',
      listings: { title: 'Dune', author: 'Frank Herbert', city: 'Oak Park', state: 'IL' },
    }
    render(<DashboardClient {...baseProps} exchanges={[asBuyer]} defaultTab="exchanges" />)
    const link = screen.getByRole('link', { name: /Directions/ })
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps/dir/?api=1&destination=555%20Oak%20Ave%20Unit%203%2C%20Oak%20Park%2C%20IL')
    // An action, so it lives with the other buttons, not inside the address line.
    expect(screen.getByTestId('exchange-action-row')).toContainElement(link)
  })

  it('lists the pickup details as labelled lines, time first, without repeating "Ready for Pick Up"', () => {
    const asBuyer = {
      ...confirmedExchange, id: 'convo-6', buyer_id: 'me', seller_id: 'them',
      confirmed_address: '555 Oak Ave', confirmed_address_unit: 'Unit 3', confirmed_pickup: 'back porch',
      confirmed_pickup_mode: 'anytime' as const,
      listings: { title: 'Dune', author: 'Frank Herbert', city: 'Oak Park', state: 'IL' },
    }
    render(<DashboardClient {...baseProps} exchanges={[asBuyer]} defaultTab="exchanges" />)
    const details = screen.getByTestId('pickup-details')
    const labels = within(details).getAllByTestId('pickup-label').map(l => l.textContent)
    expect(labels).toEqual(['When', 'Where', 'Spot', 'Contact'])
    expect(details).toHaveTextContent('555 Oak Ave Unit 3, Oak Park, IL')
    expect(details).toHaveTextContent('back porch')
    expect(screen.queryByText(/Ready for Pick Up!/)).not.toBeInTheDocument()
  })

  it('omits the Directions link when the seller did not confirm a street address', () => {
    const asBuyer = {
      ...confirmedExchange, id: 'convo-5', buyer_id: 'me', seller_id: 'them',
      confirmed_address: null, confirmed_address_unit: null,
      listings: { title: 'Dune', author: 'Frank Herbert', city: 'Oak Park', state: 'IL' },
    }
    render(<DashboardClient {...baseProps} exchanges={[asBuyer]} defaultTab="exchanges" />)
    expect(screen.queryByRole('link', { name: /Directions/ })).not.toBeInTheDocument()
  })
})

describe('DashboardClient — My Listings active/paused split', () => {
  const activeListing = {
    id: 'listing-active', title: 'Dune', author: 'Frank Herbert',
    price: null, condition: 'good', status: 'active', photo_url: null,
  }
  const pausedListing = {
    id: 'listing-paused', title: 'Neuromancer', author: 'William Gibson',
    price: null, condition: 'fair', status: 'paused', photo_url: null,
  }
  const pendingListing = {
    id: 'listing-pending', title: 'Snow Crash', author: 'Neal Stephenson',
    price: null, condition: 'good', status: 'pending', photo_url: null,
  }
  const soldListing = {
    id: 'listing-sold', title: 'The Hobbit', author: 'J.R.R. Tolkien',
    price: null, condition: 'good', status: 'sold', photo_url: null,
  }

  it('shows an active listing with Pause and Delete, not Mark Sold or Re-list', () => {
    render(<DashboardClient {...baseProps} listings={[activeListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.getByText('Dune')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Mark Sold' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Re-list' })).not.toBeInTheDocument()
  })

  it('shows a paused listing in the Paused section with Resume and Delete', () => {
    render(<DashboardClient {...baseProps} listings={[pausedListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.getByText(/Paused \(1\)/)).toBeInTheDocument()
    expect(screen.getByText('Neuromancer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })

  it('keeps a pending listing in My Listings, with a Pending button in place of Edit, Pause and Delete', () => {
    render(<DashboardClient {...baseProps} listings={[pendingListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.getByText('Snow Crash')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pending — view in Exchanges' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(screen.queryByText(/No active listings/)).not.toBeInTheDocument()
  })

  it("opens the Exchanges tab when a pending listing's Pending button is clicked", () => {
    const exchange = { ...pendingExchange, listing_id: 'listing-pending', listings: { title: 'Snow Crash', author: 'Neal Stephenson' } }
    const { container } = render(<DashboardClient {...baseProps} listings={[pendingListing]} exchanges={[exchange]} defaultTab="listings" />)
    fireEvent.click(screen.getByRole('button', { name: 'Pending — view in Exchanges' }))
    expect(container.querySelector('.dash-tab.is-active')?.textContent).toContain('Exchanges')
    expect(screen.getByRole('heading', { name: 'Sold / Requested · 1' })).toBeInTheDocument()
  })

  it('keeps the active listing options on active rows alongside a pending one', () => {
    render(<DashboardClient {...baseProps} listings={[pendingListing, activeListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Delete' })).toHaveLength(1)
    expect(screen.getAllByRole('link', { name: 'Edit' })).toHaveLength(1)
  })

  it('drops a listing from My Listings once the purchase is completed (sold)', () => {
    render(<DashboardClient {...baseProps} listings={[soldListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.queryByText('The Hobbit')).not.toBeInTheDocument()
    expect(screen.getByText(/No active listings/)).toBeInTheDocument()
  })

  it('omits the Paused section when there are no paused listings', () => {
    render(<DashboardClient {...baseProps} listings={[activeListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.queryByText(/Paused/)).not.toBeInTheDocument()
  })

  it('shows the true lifetime count in the header even when some listings are hidden from this tab', () => {
    render(<DashboardClient {...baseProps} listings={[activeListing, soldListing]} exchanges={[]} defaultTab="listings" />)
    expect(screen.getByText('2 books posted')).toBeInTheDocument()
  })
})

describe('DashboardClient — wallet balance', () => {
  it('shows the real credit balance instead of a hardcoded 0', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} profile={{ ...baseProps.profile, credits: 7 }} defaultTab="wallet" />)
    expect(screen.getByText('7')).toBeInTheDocument()
  })

  it('disables the Buy Credits button with a Coming soon label', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="wallet" />)
    const buyButton = screen.getByRole('button', { name: /Buy Credits/ })
    expect(buyButton).toBeDisabled()
    expect(buyButton.textContent).toMatch(/Coming soon/)
  })
})

describe('DashboardClient — wallet rate line', () => {
  it('shows the credit rate exactly once', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="wallet" />)
    expect(screen.getAllByText('1 credit = 1 book · $5 each')).toHaveLength(1)
    expect(screen.queryByText('$5.00 per credit')).not.toBeInTheDocument()
  })
})

describe('DashboardClient — checklist steps', () => {
  const base = { ...baseProps.profile, email_verified: true, phone_verified: false, onboarding_bonus_claimed: false }
  const books = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `l${i}`, title: `B${i}`, author: 'A', condition: 'Good', status: 'active' }))

  it('hides actions for completed steps', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={base} listings={books(3)}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} />)
    expect(screen.getByText('2 of 3 done')).toBeInTheDocument()
    expect(screen.getByText('Post 3 books')).toBeInTheDocument()
    expect(screen.getByText('3 of 3 · a bundle counts each book')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resend email' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Post a book' })).not.toBeInTheDocument()
  })

  it('offers Post a book with 1 book', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={base} listings={books(1)}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} />)
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Post a book' })).toHaveAttribute('href', '/post')
  })
})

describe('DashboardClient — transaction history', () => {
  const tx = [
    { id: 't1', amount: -1, reason: 'purchase_spent', created_at: '2026-08-01T00:00:00.000Z' },
    { id: 't2', amount: 1, reason: 'sale_earned', created_at: '2026-08-02T00:00:00.000Z' },
  ]

  it('renders real transactions when present', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={tx} defaultTab="wallet" />)
    expect(screen.getByText(/Spent 1 credit/)).toBeInTheDocument()
    expect(screen.getByText(/Earned 1 credit/)).toBeInTheDocument()
  })

  it('shows the empty state when there are no transactions', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} defaultTab="wallet" />)
    expect(screen.getByText('No transactions yet.')).toBeInTheDocument()
  })
})

describe('DashboardClient — onboarding checklist', () => {
  const unclaimedProfile = { ...baseProps.profile, email_verified: false, phone_verified: false, onboarding_bonus_claimed: false }

  it('shows the checklist with books-posted progress when the bonus is unclaimed', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unclaimedProfile}
      listings={[{ id: 'l1', title: 'Dune', author: 'Herbert', condition: 'Good', status: 'active' }]}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} />)
    expect(screen.getByText('Earn your first credit')).toBeInTheDocument()
    expect(screen.getByText('0 of 3 done')).toBeInTheDocument()
    expect(screen.getByText('1 of 3 · a bundle counts each book')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Post a book' })).toHaveAttribute('href', '/post')
  })

  it('shows the bonus-earned message instead of the checklist once claimed', () => {
    const recent = [{ id: 'b1', amount: 1, reason: 'onboarding_bonus', created_at: new Date().toISOString() }]
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={recent}
      profile={{ ...unclaimedProfile, onboarding_bonus_claimed: true }}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} />)
    expect(screen.getByText(/Bonus earned/)).toBeInTheDocument()
    expect(screen.getByAltText('Credit coin')).toHaveAttribute('src', '/home/credit-coin-small.png')
    expect(screen.queryByText('Earn your first credit')).not.toBeInTheDocument()
  })

  it('hides the bonus strip once the bonus is over 7 days old', () => {
    const old = [{ id: 'b1', amount: 1, reason: 'onboarding_bonus', created_at: new Date(Date.now() - 8 * 86400000).toISOString() }]
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={old}
      profile={{ ...unclaimedProfile, onboarding_bonus_claimed: true }}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} />)
    expect(screen.queryByText(/Bonus earned/)).not.toBeInTheDocument()
  })

  it('calls resendEmailConfirmation when the resend button is clicked', async () => {
    const resend = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unclaimedProfile} defaultTab="wallet" resendEmailConfirmation={resend} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend email/ }))
    expect(resend).toHaveBeenCalled()
  })

  it('confirms a successful resend to the user', async () => {
    const resend = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unclaimedProfile} defaultTab="wallet" resendEmailConfirmation={resend} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend email/ }))
    expect(await screen.findByText(/Confirmation email sent/)).toBeInTheDocument()
  })

  it('surfaces a failed resend instead of failing silently', async () => {
    const resend = vi.fn(() => Promise.resolve({ ok: false, error: 'Rate limit exceeded.' }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unclaimedProfile} defaultTab="wallet" resendEmailConfirmation={resend} />)
    fireEvent.click(screen.getByRole('button', { name: /Resend email/ }))
    expect(await screen.findByText('Rate limit exceeded.')).toBeInTheDocument()
  })
})

describe('DashboardClient — phone verification', () => {
  const unverifiedProfile = { ...baseProps.profile, email_verified: true, phone_verified: false, onboarding_bonus_claimed: false, phone: '3125550100' }

  beforeEach(() => { refreshMock.mockClear() })

  it('refreshes the server-rendered profile after a successful verification', async () => {
    const verifyOtp = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unverifiedProfile}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} sendPhoneOtp={vi.fn(() => Promise.resolve({ ok: true }))} verifyPhoneOtp={verifyOtp} />)

    fireEvent.click(screen.getByRole('button', { name: /Verify Phone/ }))
    fireEvent.change(await screen.findByPlaceholderText(/6-digit code/), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirm code/ }))

    await waitFor(() => expect(refreshMock).toHaveBeenCalled())
  })

  it('does not refresh when verification fails', async () => {
    const verifyOtp = vi.fn(() => Promise.resolve({ ok: false, error: 'Invalid code.' }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unverifiedProfile}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} sendPhoneOtp={vi.fn(() => Promise.resolve({ ok: true }))} verifyPhoneOtp={verifyOtp} />)

    fireEvent.click(screen.getByRole('button', { name: /Verify Phone/ }))
    fireEvent.change(await screen.findByPlaceholderText(/6-digit code/), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirm code/ }))

    expect(await screen.findByText('Invalid code.')).toBeInTheDocument()
    expect(refreshMock).not.toHaveBeenCalled()
  })

  it('sends an OTP and then verifies it', async () => {
    const sendOtp = vi.fn(() => Promise.resolve({ ok: true }))
    const verifyOtp = vi.fn(() => Promise.resolve({ ok: true }))
    render(<DashboardClient {...baseProps} exchanges={[]} transactions={[]} profile={unverifiedProfile}
      defaultTab="wallet" resendEmailConfirmation={vi.fn()} sendPhoneOtp={sendOtp} verifyPhoneOtp={verifyOtp} />)

    fireEvent.click(screen.getByRole('button', { name: /Verify Phone/ }))
    fireEvent.click(screen.getByRole('button', { name: /Send code/ }))
    expect(sendOtp).toHaveBeenCalled()

    const codeInput = await screen.findByPlaceholderText(/6-digit code/)
    fireEvent.change(codeInput, { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirm code/ }))
    expect(verifyOtp).toHaveBeenCalled()
  })
})

describe('DashboardClient — saved listings', () => {
  const activeSaved = { id: 'listing-active', title: 'Dune', author: 'Frank Herbert', condition: 'Good', status: 'active' }
  const soldSaved = { id: 'listing-sold', title: 'Educated', author: 'Tara Westover', condition: 'Fair', status: 'sold' }

  it('shows a Sold badge and a Move to To Be Read button on a sold saved listing', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} savedListings={[soldSaved]} defaultTab="saved" />)
    expect(screen.getByText('Sold')).toBeInTheDocument()
    expect(screen.getByText('📖 Move to To Be Read')).toBeInTheDocument()
  })

  it('does not show a Sold badge or the Move to To Be Read button on an active saved listing', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} savedListings={[activeSaved]} defaultTab="saved" />)
    expect(screen.queryByText('Sold')).not.toBeInTheDocument()
    expect(screen.queryByText('📖 Move to To Be Read')).not.toBeInTheDocument()
  })

  it('still shows the Unsave button on a sold saved listing', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} savedListings={[soldSaved]} defaultTab="saved" />)
    expect(screen.getByText('💔 Unsave')).toBeInTheDocument()
  })

  it("wires the Move to To Be Read button's hidden field to the correct listing", () => {
    const { container } = render(<DashboardClient {...baseProps} exchanges={[]} savedListings={[soldSaved]} defaultTab="saved" />)
    const button = screen.getByText('📖 Move to To Be Read')
    const form = button.closest('form')!
    expect(form.querySelector('input[name="listing_id"]')).toHaveValue('listing-sold')
  })
})

describe('DashboardClient — seller pickup availability', () => {
  function openConfirmPopup() {
    render(<DashboardClient {...baseProps} exchanges={[pendingExchange]} defaultTab="exchanges" />)
    fireEvent.click(screen.getByText('✅ Confirm — Send My Contact Info'))
  }

  it('shows the three availability options after clicking Confirm, none selected by default', () => {
    openConfirmPopup()
    expect(screen.getByRole('heading', { name: /When can they pick it up\?/ })).toBeInTheDocument()
    const windowOption = screen.getByRole('radio', { name: /Time window/ })
    const afterOption = screen.getByRole('radio', { name: /After a time/ })
    const anytimeOption = screen.getByRole('radio', { name: /Ready now/ })
    expect(windowOption).not.toBeChecked()
    expect(afterOption).not.toBeChecked()
    expect(anytimeOption).not.toBeChecked()
    expect(windowOption).toBeRequired()
  })

  it('reveals required date, start-time, and end-time fields when Time window is selected', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByRole('radio', { name: /Time window/ }))
    expect(screen.getByLabelText('Date')).toBeRequired()
    expect(screen.getByLabelText('Start time')).toBeRequired()
    expect(screen.getByLabelText('End time')).toBeRequired()
  })

  it('reveals only date and start time when After a time is selected', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByRole('radio', { name: /After a time/ }))
    expect(screen.getByLabelText('Date')).toBeRequired()
    expect(screen.getByLabelText('Start time')).toBeRequired()
    expect(screen.queryByLabelText('End time')).not.toBeInTheDocument()
  })

  it('reveals no date/time fields when Ready now is selected', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByRole('radio', { name: /Ready now/ }))
    expect(screen.queryByLabelText('Date')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Start time')).not.toBeInTheDocument()
  })

  it('puts the pickup time first, marked required, above the address', () => {
    openConfirmPopup()
    const heading = screen.getByRole('heading', { name: /When can they pick it up\?/ })
    expect(heading).toHaveTextContent(/Required/i)
    const address = document.querySelector('.dash-modal input[name="address"]')!
    expect(heading.compareDocumentPosition(address) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('explains each pickup option in a line of its own', () => {
    openConfirmPopup()
    expect(screen.getByText('Between two times on one day')).toBeInTheDocument()
    expect(screen.getByText('Any time after a set time on one day')).toBeInTheDocument()
    expect(screen.getByText('They can come whenever')).toBeInTheDocument()
  })

  it('shows the date and time fields inside the pickup-time section', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByRole('radio', { name: /Time window/ }))
    const section = screen.getByRole('heading', { name: /When can they pick it up\?/ }).closest('fieldset')!
    expect(section).toContainElement(screen.getByLabelText('Date'))
  })

  it('submitting without a pickup time shows a clear message and keeps the popup open', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByText('✅ Submit Confirmation'))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose when the buyer can pick it up.')
    expect(document.querySelector('.dash-modal')).toBeInTheDocument()
    expect(baseProps.confirmExchange).not.toHaveBeenCalled()
  })

  it('choosing a pickup time clears that message', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByText('✅ Submit Confirmation'))
    fireEvent.click(screen.getByRole('radio', { name: /Ready now/ }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('a time window with no date or times asks for them instead of submitting', () => {
    openConfirmPopup()
    fireEvent.click(screen.getByRole('radio', { name: /Time window/ }))
    fireEvent.click(screen.getByText('✅ Submit Confirmation'))
    expect(screen.getByRole('alert')).toHaveTextContent('Add the date and times for the pickup.')
    expect(document.querySelector('.dash-modal')).toBeInTheDocument()
  })
})

describe('DashboardClient — buyer pickup availability display', () => {
  const confirmedExchange = {
    id: 'convo-2', listing_id: 'listing-2', buyer_id: 'me', seller_id: 'them',
    created_at: '2026-08-01T00:00:00.000Z',
    exchange_status: 'confirmed' as const, completed_at: null, buyer_hidden: false, seller_hidden: false,
    sellerRating: null, reviewed: false,
    listings: { title: 'Dune', author: 'Frank Herbert' },
    buyer: { name: 'Me' }, seller: { name: 'Neighbor' },
    messages: [],
  }

  it("shows the seller's pickup availability on the buyer's Ready for Pick Up card", () => {
    const ex = { ...confirmedExchange, confirmed_pickup_mode: 'anytime' as const }
    render(<DashboardClient {...baseProps} exchanges={[ex]} defaultTab="exchanges" />)
    expect(screen.getByText(/Ready for pickup now/)).toBeInTheDocument()
  })

  it("keeps Ready for pickup on the buyer's row, with no seller reminder", () => {
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    expect(screen.getByTestId('exchange-status')).toHaveTextContent('Ready for pickup')
    expect(screen.queryByTestId('seller-pickup-reminder')).not.toBeInTheDocument()
  })

  it('omits the availability line when the seller did not set one', () => {
    render(<DashboardClient {...baseProps} exchanges={[confirmedExchange]} defaultTab="exchanges" />)
    expect(screen.queryByText(/Ready for pickup now/)).not.toBeInTheDocument()
  })
})

// The nav's credits pill links to /profile?tab=wallet. When the user is
// already on the Dashboard, that navigation keeps the component mounted and
// only changes the URL, so the open tab has to follow the URL's ?tab=.
describe('DashboardClient — following the ?tab= in the URL', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.history.replaceState(null, '', '/profile')
  })

  const tabButton = (name: string) => screen.getByRole('button', { name: new RegExp(name) })

  it('switches to the Wallet when a link changes ?tab= while mounted, even if defaultTab is stale', () => {
    // Arrived on the Wallet, then clicked My Listings…
    window.history.replaceState(null, '', '/profile?tab=wallet')
    const { rerender } = render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="wallet" />)
    fireEvent.click(tabButton('My Listings'))
    expect(tabButton('My Listings')).toHaveClass('is-active')
    // …then the credits pill navigates to ?tab=wallet. The server's defaultTab
    // was already "wallet", so only the URL changes.
    window.history.pushState(null, '', '/profile?tab=wallet')
    rerender(<DashboardClient {...baseProps} exchanges={[]} defaultTab="wallet" />)
    expect(tabButton('Wallet')).toHaveClass('is-active')
    expect(tabButton('My Listings')).not.toHaveClass('is-active')
  })

  it('ignores an unrecognised ?tab= value', () => {
    window.history.replaceState(null, '', '/profile?tab=bogus')
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="listings" />)
    expect(tabButton('My Listings')).toHaveClass('is-active')
  })

  it('records the clicked tab in the URL, keeping other params', () => {
    window.history.replaceState(null, '', '/profile?tab=wallet&success=1')
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="wallet" />)
    fireEvent.click(tabButton('My Listings'))
    expect(window.location.pathname).toBe('/profile')
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('listings')
    expect(new URLSearchParams(window.location.search).get('success')).toBe('1')
  })
})

describe('DashboardClient — deleted members and used phone numbers', () => {
  const unclaimed = { ...baseProps.profile, email_verified: true, phone_verified: true, onboarding_bonus_claimed: false }

  it('moves a cancelled exchange out of Sold and into History', () => {
    const cancelled = { ...pendingExchange, exchange_status: 'cancelled' as const, completed_at: '2026-12-31T00:00:00.000Z', buyer: { username: null, deleted_at: '2026-12-31T00:00:00.000Z' } }
    render(<DashboardClient {...baseProps} exchanges={[cancelled]} defaultTab="exchanges" />)
    expect(screen.getByText('No active sales')).toBeInTheDocument()
    expect(screen.getByText(/This exchange was cancelled because the/)).toBeInTheDocument()
  })

  it('replaces the checklist when the phone number has already earned the credit', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} profile={unclaimed} bonusPhoneUsed defaultTab="wallet" />)
    expect(screen.getByText('This phone number has already earned the welcome credit.')).toBeInTheDocument()
    expect(screen.queryByText('Earn your first credit')).not.toBeInTheDocument()
    expect(screen.queryByText('Post 3 books')).not.toBeInTheDocument()
    // They can still switch to a number that hasn't earned it.
    fireEvent.click(screen.getByRole('button', { name: 'Use a different number' }))
    expect(screen.getByRole('button', { name: 'Send code' })).toBeInTheDocument()
  })

  it('shows no Wallet badge for a used number', () => {
    const { rerender } = render(<DashboardClient {...baseProps} exchanges={[]} profile={unclaimed} defaultTab="listings" />)
    const wallet = () => screen.getByRole('button', { name: /Wallet/ })
    expect(wallet().textContent).toContain('1')
    rerender(<DashboardClient {...baseProps} exchanges={[]} profile={unclaimed} bonusPhoneUsed defaultTab="listings" />)
    expect(wallet().textContent).not.toContain('1')
  })
})

describe('DashboardClient — Profile tab', () => {
  it('links to the delete account page', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="account" />)
    expect(screen.getByRole('link', { name: 'Delete account' })).toHaveAttribute('href', '/profile/delete')
  })

  it('signs out with a GET, the only method /auth/signout answers', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="account" />)
    const form = screen.getByRole('button', { name: 'Sign Out' }).closest('form')!
    expect(form.getAttribute('action')).toBe('/auth/signout')
    expect(form.method).toBe('get')
  })
})

describe('DashboardClient — Exchanges section titles', () => {
  it('covers requests as well as agreed exchanges', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="exchanges" />)
    expect(screen.getByRole('heading', { name: /^Sold \/ Requested/ })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^Bought \/ Requested/ })).toBeInTheDocument()
  })
})

describe('DashboardClient — blocked members', () => {
  it('lists them in Profile', () => {
    render(<DashboardClient {...baseProps} exchanges={[]} defaultTab="account" blockedMembers={[{ id: 'x', name: 'Xan' }]} />)
    expect(screen.getByRole('button', { name: 'Unblock Xan' })).toBeInTheDocument()
  })
})
