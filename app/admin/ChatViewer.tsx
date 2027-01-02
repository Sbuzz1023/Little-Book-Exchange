'use client'
import { useState } from 'react'
import { readChat, type ChatMessage } from '@/lib/actions/adminSafety'
import { DELETED_USER } from '@/lib/displayName'
import { AdminButton } from './AdminButton'

// Read-only view of a disputed or reported chat. Loads fresh each time it opens.
export default function ChatViewer({ conversationId, names }: { conversationId: string; names: Record<string, string> }) {
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const [failed, setFailed] = useState(false)

  async function toggle() {
    if (open) { setOpen(false); return }
    setOpen(true)
    setMessages(null)
    setFailed(false)
    const result = await readChat(conversationId).catch(() => null)
    if (result?.ok) setMessages(result.messages ?? [])
    else setFailed(true)
  }

  return (
    <div className="mt-3">
      <AdminButton color="#475569" onClick={toggle}>{open ? 'Hide chat' : 'View chat'}</AdminButton>
      {open && (
        <div data-testid="chat-viewer" className="mt-2 rounded-xl p-3 font-semibold text-[13px] max-h-[320px] overflow-y-auto"
          style={{ background: '#f8fafc', color: '#334155', overflowWrap: 'anywhere' }}>
          {failed ? <p role="alert" style={{ color: '#e11d48' }}>Could not load this chat. Please try again.</p>
            : !messages ? <p>Loading chat...</p>
            : messages.length === 0 ? <p>No messages in this chat.</p>
            : messages.map((m, i) => (
              <div key={i} className="py-1">
                <p className="text-[11px]" style={{ color: '#64748b' }}>{new Date(m.created_at).toLocaleString()}</p>
                <p style={{ whiteSpace: 'pre-line' }}>
                  <b>{m.kind !== 'chat' ? 'Automatic message' : names[m.sender_id ?? ''] ?? DELETED_USER}:</b> {m.body}
                </p>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
