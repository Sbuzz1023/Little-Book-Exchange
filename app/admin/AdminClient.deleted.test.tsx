import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import AdminClient from './AdminClient'

vi.mock('@/lib/actions/admin', () => ({ adminUpdateUserCredits: vi.fn() }))
vi.mock('@/lib/actions/emailAdmin', () => ({ openAdminChat: vi.fn() }))
vi.mock('./EmailsAdminTab', () => ({ default: () => null }))
vi.mock('./DisputesAdminTab', () => ({
  default: ({ disputes }: { disputes: { id: string; reporterName: string; otherPartyName: string }[] }) => (
    <div>{disputes.map(d => <p key={d.id}>{d.reporterName} against {d.otherPartyName}</p>)}</div>
  ),
}))

const now = new Date().toISOString()
// 'gone' deleted their account; admin_list_users leaves them out.
const tables: Record<string, unknown[]> = {
  profiles: [{ id: 'gone', username: null, deleted_at: now }, { id: 'u1', username: 'Alex', deleted_at: null }],
  listings: [{ id: 'l1', user_id: 'gone', status: 'sold', title: 'Emma', created_at: now }],
  conversations: [
    { id: 'c1', listing_id: 'l1', seller_id: 'gone', buyer_id: 'u1', exchange_status: 'completed', completed_at: now },
    { id: 'c2', listing_id: 'l1', seller_id: 'u1', buyer_id: 'gone', exchange_status: 'cancelled', completed_at: now },
  ],
  disputes: [{ id: 'd1', conversation_id: 'c1', reporter_id: 'u1', message: 'x', status: 'resolved', created_at: now, resolved_at: now }],
}
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => {
    const q = (rows: unknown[]) => {
      const chain: any = new Proxy({}, {
        get: (_t, prop) => prop === 'then'
          ? (resolve: (v: unknown) => void) => resolve({ data: rows, error: null, count: 0 })
          : () => chain,
      })
      return chain
    }
    return {
      from: (t: string) => q(tables[t] ?? []),
      rpc: () => q([{ id: 'u1', username: 'Alex', email: 'a@example.com', created_at: now }]),
      auth: { getUser: async () => ({ data: { user: null } }) },
    }
  },
}))

describe('admin panel and deleted members', () => {
  it('names them Deleted user in Recent Activity, and a cancelled exchange is not a trade', async () => {
    const { container } = render(<AdminClient />)
    await waitFor(() => expect(container.textContent).toContain('Deleted user posted "Emma"'))
    expect(container.textContent).toContain('Deleted user & Alex completed a trade')
    expect(container.textContent).not.toContain('Alex & Deleted user completed a trade')
  })

  it('names them Deleted user in disputes', async () => {
    render(<AdminClient />)
    fireEvent.click(screen.getAllByRole('button', { name: /Disputes/ })[0])
    expect(await screen.findByText('Alex against Deleted user')).toBeInTheDocument()
  })
})
