import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { it, expect, vi, beforeEach } from 'vitest'
import BlockedMembers from './BlockedMembers'
import { unblockMember } from '@/lib/actions/safety'

const refresh = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))
vi.mock('@/lib/actions/safety', () => ({ unblockMember: vi.fn() }))
beforeEach(() => { vi.clearAllMocks(); vi.mocked(unblockMember).mockResolvedValue({ ok: true }) })

it('shows nothing when nobody is blocked', () => {
  expect(render(<BlockedMembers members={[]} />).container).toBeEmptyDOMElement()
})
it('lists them and unblocks one', async () => {
  render(<BlockedMembers members={[{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Unblock Bo' }))
  await waitFor(() => expect(refresh).toHaveBeenCalled())
  expect(unblockMember).toHaveBeenCalledWith('b')
})
it('says when it could not', async () => {
  vi.mocked(unblockMember).mockResolvedValue({ ok: false, error: 'Nope' })
  render(<BlockedMembers members={[{ id: 'a', name: 'Ann' }]} />)
  fireEvent.click(screen.getByRole('button', { name: 'Unblock Ann' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Nope')
})
