import { render, fireEvent, waitFor } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import MessagesTab, { type MessagesTabExchange } from './MessagesTab'
import { createClient } from '@/lib/supabase/client'

vi.mock('@/lib/actions/safety', () => ({
  reportContent: vi.fn(), blockMember: vi.fn(), unblockMember: vi.fn(),
  getBlockPreview: vi.fn(async () => ({ requested: 0, confirmed: 0 })),
}))
vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(),
}))

// Marking a notification read in the database doesn't, by itself, update
// the badge/highlight already on screen — those come from server-rendered
// props (unreadCounts/unreadConversationIds) computed at the last page
// load. Without a refresh telling Next.js to re-fetch them, the read
// notification is correctly saved but the UI stays stuck showing it as
// unread until an unrelated navigation happens to reload the page.
const refreshMock = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}))

const exchanges: MessagesTabExchange[] = [
  {
    id: 'convo-1', listing_id: 'listing-1', buyer_id: 'them-1', seller_id: 'me',
    created_at: '2026-07-01T09:00:00.000Z',
    listings: { title: 'The Hobbit', author: 'J.R.R. Tolkien' },
    buyer: { name: 'Neighbor A' }, seller: { name: 'Me' },
    messages: [
      { id: 'm1', body: 'Is this still available?', sender_id: 'them-1', created_at: '2026-07-01T10:00:00.000Z' },
      { id: 'm2', body: 'Yes!', sender_id: 'me', created_at: '2026-07-01T10:05:00.000Z' },
    ],
  },
  {
    id: 'convo-2', listing_id: 'listing-2', buyer_id: 'me', seller_id: 'them-2',
    created_at: '2026-07-02T09:00:00.000Z',
    listings: { title: 'Sapiens', author: 'Yuval Noah Harari' },
    buyer: { name: 'Me' }, seller: { name: 'Neighbor B' },
    messages: [],
    sellerRating: { average: 4.5, count: 8 },
  },
]

function findButtonWithText(container: HTMLElement, text: string) {
  return Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes(text))
}

describe('MessagesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the empty-thread placeholder when no conversation is selected', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('Select a conversation to start chatting')
  })

  it('lists every conversation with the other party\'s name and listing title', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('Neighbor A')
    expect(container.textContent).toContain('The Hobbit')
    expect(container.textContent).toContain('Neighbor B')
    expect(container.textContent).toContain('Sapiens')
  })

  it('shows the selected conversation\'s messages in the thread', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('Is this still available?')
    expect(container.textContent).toContain('Yes!')
  })

  it('calls onSelectId with the conversation id when a list row is clicked', () => {
    const onSelectId = vi.fn()
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={onSelectId} />
    )
    fireEvent.click(findButtonWithText(container, 'Neighbor A')!)
    expect(onSelectId).toHaveBeenCalledWith('convo-1')
  })

  it('calls onSelectId(null) when the mobile back button is clicked', () => {
    const onSelectId = vi.fn()
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={onSelectId} />
    )
    const backButton = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === '‹')
    fireEvent.click(backButton!)
    expect(onSelectId).toHaveBeenCalledWith(null)
  })

  it('calls onSelectId(null) when the conversation title is clicked', () => {
    const onSelectId = vi.fn()
    const { getByTestId } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={onSelectId} />
    )
    fireEvent.click(getByTestId('thread-title-back'))
    expect(onSelectId).toHaveBeenCalledWith(null)
  })

  it('demo mode: sending a message appends it locally without calling Supabase', async () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'See you Saturday!' } })
    fireEvent.click(container.querySelector('button[type="submit"]')!)
    await waitFor(() => expect(container.textContent).toContain('See you Saturday!'))
    expect(createClient).not.toHaveBeenCalled()
  })

  it('non-demo mode: sending a message inserts a row via Supabase and shows it immediately', async () => {
    const inserted = { id: 'm3', conversation_id: 'convo-1', sender_id: 'me', body: 'See you Saturday!', created_at: '2026-07-01T10:10:00.000Z' }
    const single = vi.fn(() => Promise.resolve({ data: inserted, error: null }))
    const select = vi.fn(() => ({ single }))
    const insert = vi.fn(() => ({ select }))
    vi.mocked(createClient).mockReturnValue({
      from: vi.fn(() => ({ insert })),
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() })),
      removeChannel: vi.fn(),
    } as any)

    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={false} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    const input = container.querySelector('input') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'See you Saturday!' } })
    fireEvent.click(container.querySelector('button[type="submit"]')!)
    expect(insert).toHaveBeenCalledWith({
      conversation_id: 'convo-1', sender_id: 'me', body: 'See you Saturday!',
    })
    await waitFor(() => expect(container.textContent).toContain('See you Saturday!'))
  })

  it('shows the seller\'s rating badge next to their name when the other party is the seller', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-2" onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('4.5')
    expect(container.textContent).toContain('(8)')
  })

  it('does not show a rating badge when the other party is the buyer, not the seller', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    expect(container.textContent).not.toContain('★')
  })

  it('lists conversations with the most recent message activity first', () => {
    const orderedExchanges: MessagesTabExchange[] = [
      {
        id: 'convo-old', listing_id: 'listing-1', buyer_id: 'them-1', seller_id: 'me',
        created_at: '2026-01-01T00:00:00.000Z',
        listings: { title: 'Old Book', author: 'A' },
        buyer: { name: 'Old Neighbor' }, seller: { name: 'Me' },
        messages: [{ id: 'm1', body: 'hi', sender_id: 'them-1', created_at: '2026-01-01T00:05:00.000Z' }],
      },
      {
        id: 'convo-new', listing_id: 'listing-2', buyer_id: 'them-2', seller_id: 'me',
        created_at: '2026-07-01T00:00:00.000Z',
        listings: { title: 'New Book', author: 'B' },
        buyer: { name: 'New Neighbor' }, seller: { name: 'Me' },
        messages: [{ id: 'm2', body: 'hey', sender_id: 'them-2', created_at: '2026-07-30T00:00:00.000Z' }],
      },
    ]
    const { container } = render(
      <MessagesTab exchanges={orderedExchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    const oldIndex = container.textContent!.indexOf('Old Neighbor')
    const newIndex = container.textContent!.indexOf('New Neighbor')
    expect(newIndex).toBeGreaterThanOrEqual(0)
    expect(newIndex).toBeLessThan(oldIndex)
  })

  it('falls back to the conversation\'s own created_at when it has no messages yet', () => {
    const orderedExchanges: MessagesTabExchange[] = [
      {
        id: 'convo-old-empty', listing_id: 'listing-1', buyer_id: 'them-1', seller_id: 'me',
        created_at: '2026-01-01T00:00:00.000Z',
        listings: { title: 'Old Book', author: 'A' },
        buyer: { name: 'Old Neighbor' }, seller: { name: 'Me' },
        messages: [],
      },
      {
        id: 'convo-new-empty', listing_id: 'listing-2', buyer_id: 'them-2', seller_id: 'me',
        created_at: '2026-07-01T00:00:00.000Z',
        listings: { title: 'New Book', author: 'B' },
        buyer: { name: 'New Neighbor' }, seller: { name: 'Me' },
        messages: [],
      },
    ]
    const { container } = render(
      <MessagesTab exchanges={orderedExchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    const oldIndex = container.textContent!.indexOf('Old Neighbor')
    const newIndex = container.textContent!.indexOf('New Neighbor')
    expect(newIndex).toBeGreaterThanOrEqual(0)
    expect(newIndex).toBeLessThan(oldIndex)
  })
})

describe('MessagesTab — unread highlighting', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    refreshMock.mockClear()
  })

  it('highlights a conversation row that has an unread message notification', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} unreadConversationIds={['convo-1']} />
    )
    expect(container.querySelector('[data-testid="conversation-row-unread"]')).not.toBeNull()
  })

  it('does not highlight a conversation with no unread notification', () => {
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} unreadConversationIds={[]} />
    )
    expect(container.querySelector('[data-testid="conversation-row-unread"]')).toBeNull()
  })

  it('marks the conversation read via Supabase when selected in non-demo mode', () => {
    const update = vi.fn(() => ({ eq: vi.fn().mockReturnThis() }))
    vi.mocked(createClient).mockReturnValue({
      from: vi.fn(() => ({ update })),
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() })),
      removeChannel: vi.fn(),
    } as any)

    const onSelectId = vi.fn()
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={false} selectedId={null} onSelectId={onSelectId} unreadConversationIds={['convo-1']} />
    )
    fireEvent.click(findButtonWithText(container, 'Neighbor A')!)
    expect(onSelectId).toHaveBeenCalledWith('convo-1')
    expect(update).toHaveBeenCalledWith({ read: true })
  })

  it('does not call Supabase to mark read in demo mode', () => {
    const onSelectId = vi.fn()
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={onSelectId} unreadConversationIds={['convo-1']} />
    )
    fireEvent.click(findButtonWithText(container, 'Neighbor A')!)
    expect(createClient).not.toHaveBeenCalled()
  })

  it('refreshes the page after marking a conversation read, so the Messages tab badge and this row\'s highlight actually update', async () => {
    const update = vi.fn(() => ({ eq: vi.fn().mockReturnThis() }))
    vi.mocked(createClient).mockReturnValue({
      from: vi.fn(() => ({ update })),
      channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() })),
      removeChannel: vi.fn(),
    } as any)

    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={false} selectedId={null} onSelectId={vi.fn()} unreadConversationIds={['convo-1']} />
    )
    fireEvent.click(findButtonWithText(container, 'Neighbor A')!)
    await waitFor(() => expect(refreshMock).toHaveBeenCalled())
  })

  it('does not refresh when selecting a conversation that was already read', () => {
    const onSelectId = vi.fn()
    const { container } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={false} selectedId={null} onSelectId={onSelectId} unreadConversationIds={[]} />
    )
    fireEvent.click(findButtonWithText(container, 'Neighbor A')!)
    expect(refreshMock).not.toHaveBeenCalled()
  })
})

describe('MessagesTab — admin conversations', () => {
  const adminExchanges: MessagesTabExchange[] = [
    {
      id: 'admin-convo-1', type: 'admin', user_id: 'me', repliable: false,
      created_at: '2026-08-01T09:00:00.000Z',
      messages: [
        { id: 'a1', body: "We've added 3 new pickup spots in your area!", sender_id: 'admin-1', created_at: '2026-08-01T09:00:00.000Z' },
      ],
    },
    {
      id: 'admin-convo-2', type: 'admin', user_id: 'me', repliable: true,
      created_at: '2026-08-02T09:00:00.000Z',
      messages: [],
    },
  ]

  it('shows a fixed "Little Book Exchange Team" identity for an admin-type conversation', () => {
    const { container } = render(
      <MessagesTab exchanges={adminExchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('Little Book Exchange Team')
  })

  it('does not show a listing line for an admin-type conversation', () => {
    const { container } = render(
      <MessagesTab exchanges={adminExchanges} userId="me" isDemo={true} selectedId="admin-convo-1" onSelectId={vi.fn()} />
    )
    expect(container.textContent).not.toContain('📚')
  })

  it('shows a disabled-input notice instead of the message form when repliable is false', () => {
    const { container } = render(
      <MessagesTab exchanges={adminExchanges} userId="me" isDemo={true} selectedId="admin-convo-1" onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain("Announcement — replies aren't enabled")
    expect(container.querySelector('form')).toBeNull()
  })

  it('still shows an enabled message form for a repliable admin-type conversation', () => {
    const { container } = render(
      <MessagesTab exchanges={adminExchanges} userId="me" isDemo={true} selectedId="admin-convo-2" onSelectId={vi.fn()} />
    )
    expect(container.querySelector('form')).not.toBeNull()
    expect(container.textContent).not.toContain("replies aren't enabled")
  })

  it('renders correctly when an exchange conversation and an admin conversation are both in the list', () => {
    const mixedExchanges: MessagesTabExchange[] = [
      {
        id: 'exchange-1', listing_id: 'listing-1', buyer_id: 'them-1', seller_id: 'me',
        created_at: '2026-08-01T09:00:00.000Z',
        listings: { title: 'The Hobbit', author: 'J.R.R. Tolkien' },
        buyer: { name: 'Neighbor A' }, seller: { name: 'Me' },
        messages: [],
      },
      {
        id: 'admin-convo-mixed', type: 'admin', user_id: 'me', repliable: false,
        created_at: '2026-08-02T09:00:00.000Z',
        messages: [{ id: 'a1', body: 'Announcement body', sender_id: 'admin-1', created_at: '2026-08-02T09:00:00.000Z' }],
      },
    ]
    const { container } = render(
      <MessagesTab exchanges={mixedExchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('Neighbor A')
    expect(container.textContent).toContain('The Hobbit')
    expect(container.textContent).toContain('Little Book Exchange Team')
    const listingMatches = container.textContent!.match(/📚/g) ?? []
    expect(listingMatches.length).toBe(1)
  })
})

describe('MessagesTab — book card', () => {
  const bookConvo = (over: Partial<MessagesTabExchange> = {}): MessagesTabExchange => ({
    ...exchanges[0],
    listings: { title: 'The Hobbit', author: 'J.R.R. Tolkien', cover_url: 'https://covers.example/hobbit.jpg' },
    ...over,
  })

  it('shows the book card with cover, title, author and a Back to book link', () => {
    const { getByTestId, getByRole } = render(
      <MessagesTab exchanges={[bookConvo()]} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    const card = getByTestId('thread-book-card')
    expect(card.textContent).toContain('The Hobbit')
    expect(card.textContent).toContain('J.R.R. Tolkien')
    expect(card.querySelector('img')?.getAttribute('src')).toBe('https://covers.example/hobbit.jpg')
    expect(getByRole('link', { name: /Back to book/ }).getAttribute('href')).toBe('/listings/listing-1')
  })

  it('shows the card without a button when the listing was deleted', () => {
    const { getByTestId, queryByRole } = render(
      <MessagesTab
        exchanges={[bookConvo({ listing_id: null, listings: { title: 'Unknown', author: '' } })]}
        userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()}
      />
    )
    expect(getByTestId('thread-book-card').textContent).toContain('Unknown')
    expect(queryByRole('link', { name: /Back to book/ })).toBeNull()
  })

  it('shows no book card for a support conversation', () => {
    const admin: MessagesTabExchange = {
      id: 'admin-x', type: 'admin', user_id: 'me', repliable: true,
      created_at: '2026-08-02T09:00:00.000Z', messages: [],
    }
    const { queryByTestId, queryByText } = render(
      <MessagesTab exchanges={[admin]} userId="me" isDemo={true} selectedId="admin-x" onSelectId={vi.fn()} />
    )
    expect(queryByTestId('thread-book-card')).toBeNull()
    expect(queryByText(/Back to book/)).toBeNull()
  })
})

describe('MessagesTab — folk restyle: avatars and who-header', () => {
  const asBuyer: MessagesTabExchange = {
    id: 'c-buy', listing_id: 'l-1', buyer_id: 'me', seller_id: 'them-s',
    created_at: '2026-07-01T09:00:00.000Z',
    listings: { title: 'Dune', author: 'Frank Herbert' },
    buyer: { username: 'buzz' }, seller: { username: 'SeanB', city: 'Portland', state: 'OR' },
    messages: [
      { id: 'b1', body: 'Hi there', sender_id: 'them-s', created_at: '2026-07-01T10:00:00.000Z' },
      { id: 'b2', body: 'Still have it', sender_id: 'them-s', created_at: '2026-07-01T10:01:00.000Z' },
      { id: 'b3', body: 'Great', sender_id: 'me', created_at: '2026-07-01T10:02:00.000Z' },
      { id: 'b4', body: 'Saturday?', sender_id: 'them-s', created_at: '2026-07-01T10:03:00.000Z' },
    ],
  }
  const asSeller: MessagesTabExchange = {
    id: 'c-sell', listing_id: 'l-2', buyer_id: 'them-b', seller_id: 'me',
    created_at: '2026-07-01T09:00:00.000Z',
    listings: { title: 'Emma', author: 'Jane Austen' },
    buyer: { username: 'buzz' }, seller: { username: 'SeanB' },
    messages: [],
  }
  const support: MessagesTabExchange = {
    id: 'c-sup', type: 'admin', user_id: 'me', repliable: true,
    created_at: '2026-07-01T09:00:00.000Z',
    messages: [{ id: 's1', body: 'Welcome!', sender_id: 'admin-1', created_at: '2026-07-01T10:00:00.000Z' }],
  }

  it('list rows show nav-style initials for the other person', () => {
    const { getAllByTestId } = render(
      <MessagesTab exchanges={[asBuyer, asSeller]} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    const initials = getAllByTestId('message-avatar').map(a => a.textContent)
    expect(initials).toContain('SB')
    expect(initials).toContain('B')
  })

  it('header shows the other person\'s initials avatar, name, "Seller" and their city when I am the buyer', () => {
    const { getByTestId } = render(
      <MessagesTab exchanges={[asBuyer]} userId="me" isDemo={true} selectedId="c-buy" onSelectId={vi.fn()} />
    )
    const header = getByTestId('thread-header')
    expect(header.querySelector('[data-testid="message-avatar"]')?.textContent).toBe('SB')
    expect(header.textContent).toContain('SeanB')
    expect(getByTestId('thread-header-role').textContent).toBe('Seller · Portland, OR')
  })

  it('header says "Buyer" (no location when unknown) when I am the seller', () => {
    const { getByTestId } = render(
      <MessagesTab exchanges={[asSeller]} userId="me" isDemo={true} selectedId="c-sell" onSelectId={vi.fn()} />
    )
    expect(getByTestId('thread-header-role').textContent).toBe('Buyer')
  })

  it('header says "Support" and uses the sprout logo for a support thread', () => {
    const { getByTestId } = render(
      <MessagesTab exchanges={[support]} userId="me" isDemo={true} selectedId="c-sup" onSelectId={vi.fn()} />
    )
    expect(getByTestId('thread-header-role').textContent).toBe('Support')
    const logo = getByTestId('thread-header').querySelector('img')
    expect(logo?.getAttribute('alt')).toBe('Little Book Exchange')
  })

  it('support list row avatar is the logo', () => {
    const { getByAltText } = render(
      <MessagesTab exchanges={[support]} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    expect(getByAltText('Little Book Exchange')).toBeTruthy()
  })

  it('their message groups show their avatar once per group and no grey name; mine have none', () => {
    const { getByTestId } = render(
      <MessagesTab exchanges={[asBuyer]} userId="me" isDemo={true} selectedId="c-buy" onSelectId={vi.fn()} />
    )
    const thread = getByTestId('thread-messages')
    expect(thread.textContent).not.toContain('SeanB')
    const avatars = thread.querySelectorAll('[data-testid="message-avatar"]')
    // two groups of theirs (b1+b2, b4); my b3 has no avatar
    expect(avatars.length).toBe(2)
    avatars.forEach(a => expect(a.textContent).toBe('SB'))
  })
})

describe('MessagesTab — scrolling', () => {
  const scrollIntoViewSpy = vi.fn()
  const scrollTopSets: number[] = []
  let originalScrollIntoView: unknown
  let scrollHeightDesc: PropertyDescriptor | undefined
  let scrollTopDesc: PropertyDescriptor | undefined

  beforeEach(() => {
    vi.clearAllMocks()
    scrollTopSets.length = 0
    originalScrollIntoView = (Element.prototype as any).scrollIntoView
    ;(Element.prototype as any).scrollIntoView = scrollIntoViewSpy
    scrollHeightDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')
    scrollTopDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
    Object.defineProperty(Element.prototype, 'scrollHeight', { configurable: true, get: () => 777 })
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set(v: number) { scrollTopSets.push(v) },
    })
  })

  afterEach(() => {
    ;(Element.prototype as any).scrollIntoView = originalScrollIntoView
    if (scrollHeightDesc) Object.defineProperty(Element.prototype, 'scrollHeight', scrollHeightDesc)
    else delete (Element.prototype as any).scrollHeight
    if (scrollTopDesc) Object.defineProperty(Element.prototype, 'scrollTop', scrollTopDesc)
    else delete (Element.prototype as any).scrollTop
  })

  it('never calls scrollIntoView (which would scroll the whole page) when selecting a conversation', () => {
    const { rerender } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId={null} onSelectId={vi.fn()} />
    )
    rerender(<MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />)
    rerender(<MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-2" onSelectId={vi.fn()} />)
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()
  })

  it('scrolls only the messages container to its bottom when a conversation is shown', () => {
    const { getByTestId } = render(
      <MessagesTab exchanges={exchanges} userId="me" isDemo={true} selectedId="convo-1" onSelectId={vi.fn()} />
    )
    expect(getByTestId('thread-messages')).toBeTruthy()
    expect(scrollTopSets).toContain(777)
    expect(scrollIntoViewSpy).not.toHaveBeenCalled()
  })
})

describe('MessagesTab — the other member deleted their account', () => {
  const gone: MessagesTabExchange = {
    ...exchanges[1],
    seller: { username: null, city: '', state: '', deleted_at: '2026-12-31T00:00:00.000Z' },
    messages: [{ id: 'm9', body: 'See you Saturday', sender_id: 'them-2', created_at: '2026-07-02T10:00:00.000Z' }],
  }
  const show = () => render(
    <MessagesTab exchanges={[gone]} userId="me" isDemo={true} selectedId="convo-2" onSelectId={vi.fn()} />
  )

  it('shows Deleted user with a neutral avatar and no rating link', () => {
    const { container, getAllByTestId } = show()
    expect(container.textContent).toContain('Deleted user')
    for (const avatar of getAllByTestId('message-avatar')) {
      expect(avatar.textContent).toBe('')
      expect(avatar.className).toContain('is-deleted')
    }
    expect(container.querySelector('a[href^="/sellers/"]')).toBeNull()
  })

  it('keeps the messages but replaces the message box', () => {
    const { container, queryByPlaceholderText } = show()
    expect(container.textContent).toContain('See you Saturday')
    expect(container.textContent).toContain('This member deleted their account.')
    expect(queryByPlaceholderText('Write a message…')).toBeNull()
  })

  it('explains a cancelled exchange in the thread', () => {
    const { container } = render(
      <MessagesTab exchanges={[{ ...gone, exchange_status: 'cancelled' }]} userId="me" isDemo={true} selectedId="convo-2" onSelectId={vi.fn()} />
    )
    expect(container.textContent).toContain('This exchange was cancelled because the seller deleted their account.')
    expect(container.textContent).not.toContain('This member deleted their account.')
  })

  it('still shows the book, with the way back to it', () => {
    const { container } = show()
    expect(container.textContent).toContain('Sapiens')
    expect(container.querySelector('a[href="/listings/listing-2"]')).not.toBeNull()
  })
})

describe('MessagesTab — closed chats, reporting and failed sends', () => {
  const open = (over: Partial<MessagesTabExchange> = {}, isDemo = true) =>
    render(<MessagesTab exchanges={[{ ...exchanges[1], ...over }]} userId="me" isDemo={isDemo} selectedId="convo-2" onSelectId={vi.fn()} />)

  it('offers Unblock to the one who blocked', () => {
    const { container, getByRole, queryByRole, queryByPlaceholderText } = open({ closedReason: 'you_blocked' })
    expect(container.textContent).toContain('You blocked this member.')
    expect(getByRole('button', { name: 'Unblock' })).toBeInTheDocument()
    expect(queryByRole('button', { name: 'Block' })).toBeNull()
    expect(queryByPlaceholderText('Write a message…')).toBeNull()
  })

  it('tells the other person only that they cannot message', () => {
    const { container, queryByRole, queryByPlaceholderText } = open({ closedReason: 'unavailable' })
    expect(container.textContent).toContain("You can't message this member.")
    expect(container.textContent).not.toMatch(/blocked|suspended/i)
    expect(queryByRole('button', { name: 'Unblock' })).toBeNull()
    expect(queryByPlaceholderText('Write a message…')).toBeNull()
  })

  it('shows the dispute above the message box, or above the closed note', () => {
    const chatting = open({ disputeBy: 'other' })
    expect(chatting.container.querySelector('.dash-msg-note')!.textContent).toContain('A dispute has been filed on this exchange.')
    expect(chatting.getByPlaceholderText('Write a message…')).toBeInTheDocument()
    chatting.unmount()
    const closed = open({ disputeBy: 'other', closedReason: 'unavailable' })
    expect(closed.container.textContent).toMatch(/A dispute has been filed.*You can't message this member\./)
    expect(closed.container.textContent).not.toMatch(/blocked|suspended/i)
  })

  it('does not say "You blocked this member" twice', () => {
    const { container } = open({ disputeBy: 'you_blocked', closedReason: 'you_blocked' })
    expect(container.textContent!.match(/You blocked this member/g)).toHaveLength(1)
  })

  it('has Report and Block on a normal chat, but not on support or a deleted member', () => {
    const normal = open()
    expect(normal.getByRole('button', { name: 'Report' })).toBeInTheDocument()
    expect(normal.getByRole('button', { name: 'Block' })).toBeInTheDocument()
    normal.unmount()
    const support = open({ type: 'admin', listing_id: null, buyer_id: null, seller_id: null, user_id: 'me', listings: null })
    expect(support.queryByRole('button', { name: 'Report' })).toBeNull()
    support.unmount()
    const gone = open({ seller: { username: null, deleted_at: '2026-12-31T00:00:00Z' } })
    expect(gone.queryByRole('button', { name: 'Report' })).toBeNull()
  })

  it('keeps the book title but drops the link when the book is hidden', () => {
    const { container } = open({ bookVisible: false })
    expect(container.textContent).toContain('Sapiens')
    expect(container.querySelector('a[href="/listings/listing-2"]')).toBeNull()
  })

  it.each([
    ['Please remove offensive language and try again.', 'Please remove offensive language and try again.'],
    ['new row violates row-level security policy', "You can't message this member.", '42501'],
    ['Failed to fetch', "Your message wasn't sent. Please try again."],
  ])('keeps the text when sending fails (%s)', async (message, shown, code?: string) => {
    vi.mocked(createClient).mockReturnValue({
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }), removeChannel: vi.fn(),
      from: () => ({ insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { message, code } }) }) }) }),
    } as any)
    const { getByPlaceholderText, getByRole, findByRole } = open({}, false)
    const input = getByPlaceholderText('Write a message…')
    fireEvent.change(input, { target: { value: 'hello there' } })
    fireEvent.click(getByRole('button', { name: 'Send' }))
    expect((await findByRole('alert')).textContent).toBe(shown)
    expect(input).toHaveValue('hello there')
  })
})
