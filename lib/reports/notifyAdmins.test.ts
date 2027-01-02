import { describe, it, expect, vi, beforeEach } from 'vitest'
import { notifyAdminsOfReport } from './notifyAdmins'

vi.mock('server-only', () => ({}))
const sendEmail = vi.fn((_: { to: string; subject: string; text: string }) => Promise.resolve({ ok: true }))
vi.mock('@/lib/email/resend', () => ({ sendEmail: (m: { to: string; subject: string; text: string }) => sendEmail(m) }))
let claimed: object | null
const isNull = vi.fn((..._: unknown[]) => ({ select: () => ({ maybeSingle: () => Promise.resolve({ data: claimed }) }) }))
const tables: Record<string, unknown> = {
  reports: { update: () => ({ eq: () => ({ is: isNull }) }) },
  profiles: { select: () => ({ eq: () => Promise.resolve({ data: [{ email: 'a@x.com' }, { email: null }, { email: 'b@x.com' }] }) }) },
}
vi.mock('@/lib/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({ from: (t: string) => tables[t] }) }))

describe('notifyAdminsOfReport', () => {
  beforeEach(() => { sendEmail.mockClear(); claimed = { id: 'r1', kind: 'chat', reason: 'no_show', note: 'Waited an hour' } })
  it('emails every admin what it is about, without saying who reported it', async () => {
    expect(await notifyAdminsOfReport('r1')).toBe(true)
    expect(isNull).toHaveBeenCalledWith('admin_notified_at', null)
    expect(sendEmail.mock.calls.map(([m]) => m.to)).toEqual(['a@x.com', 'b@x.com'])
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      subject: "New report: Didn't show up",
      text: "A member reported a chat.\n\nReason: Didn't show up\nNote: Waited an hour\n\nOpen Admin > Reports to see it.",
    })
  })
  it('sends nothing twice', async () => {
    claimed = null
    expect(await notifyAdminsOfReport('r1')).toBe(false)
    expect(sendEmail).not.toHaveBeenCalled()
  })
  it('carries on when one email fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    sendEmail.mockRejectedValueOnce(new Error('down'))
    await notifyAdminsOfReport('r1')
    expect(sendEmail).toHaveBeenCalledTimes(2)
    spy.mockRestore()
  })
})
