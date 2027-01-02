import { render, screen, fireEvent } from '@testing-library/react'
import { it, expect, vi, beforeEach } from 'vitest'
import ChatViewer from './ChatViewer'
import { readChat } from '@/lib/actions/adminSafety'

vi.mock('@/lib/actions/adminSafety', () => ({ readChat: vi.fn() }))
beforeEach(() => vi.clearAllMocks())
const show = () => render(<ChatViewer conversationId="c1" names={{ u1: 'Alex', u2: 'Sam' }} />)
const toggle = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('loads the chat only when asked, names who said what, and hides again', async () => {
  vi.mocked(readChat).mockResolvedValue({ ok: true, messages: [
    { sender_id: 'u1', body: 'Is Saturday ok?', kind: 'chat', created_at: '2026-12-01T10:00:00Z' },
    { sender_id: 'u2', body: 'Exchange confirmed', kind: 'system', created_at: '2026-12-01T11:00:00Z' },
    { sender_id: 'gone', body: 'bye', kind: 'chat', created_at: '2026-12-01T12:00:00Z' },
  ] })
  show()
  expect(readChat).not.toHaveBeenCalled()
  toggle('View chat')
  const panel = await screen.findByTestId('chat-viewer')
  expect(panel).toHaveTextContent('Alex: Is Saturday ok?')
  expect(panel).toHaveTextContent('Automatic message: Exchange confirmed')
  expect(panel).toHaveTextContent('Deleted user: bye')
  expect(panel.querySelector('input, textarea')).toBeNull()
  toggle('Hide chat')
  expect(screen.queryByTestId('chat-viewer')).toBeNull()
})

it('says when there are no messages, and when it fails', async () => {
  vi.mocked(readChat).mockResolvedValueOnce({ ok: true, messages: [] })
  show()
  toggle('View chat')
  expect(await screen.findByText('No messages in this chat.')).toBeInTheDocument()
  toggle('Hide chat')
  vi.mocked(readChat).mockRejectedValueOnce(new Error('offline'))
  toggle('View chat')
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this chat.')
})
