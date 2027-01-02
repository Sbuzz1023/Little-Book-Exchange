import { describe, it, expect, vi, beforeEach } from 'vitest'
import { settleDispute, setDisputeCounts, setSuspended, closeReport, takeDownListing, markReportsRead, setDisputeFault, changeReportResult, readChat, getMemberHistory } from './adminSafety'

const requireAdmin = vi.fn()
vi.mock('./libraryLocations', () => ({ requireAdmin: () => requireAdmin() }))
let status: string | null
const rpc = vi.fn((..._: unknown[]) => Promise.resolve({ data: status, error: null }))
const inMock = vi.fn((..._: unknown[]) => Promise.resolve({ error: null }))
const update = vi.fn((..._: unknown[]) => ({ in: inMock }))
vi.mock('@/lib/supabase/server', () => ({ createClient: () => ({ rpc: (...a: unknown[]) => rpc(...a), from: () => ({ update }) }) }))

beforeEach(() => { vi.clearAllMocks(); requireAdmin.mockResolvedValue({ ok: true, userId: 'a' }); status = 'ok' })

const calls: [string, () => Promise<unknown>, string, object][] = [
  ['settleDispute', () => settleDispute('d', 'completed', 'seller', 'why'), 'admin_settle_with_fault', { p_dispute_id: 'd', p_outcome: 'completed', p_fault: 'seller', p_note: 'why' }],
  ['setDisputeFault', () => setDisputeFault('d', 'both', ''), 'admin_set_dispute_fault', { p_dispute_id: 'd', p_fault: 'both', p_note: '' }],
  ['changeReportResult', () => changeReportResult('r', 'dismissed'), 'admin_change_report_result', { p_report_id: 'r', p_status: 'dismissed' }],
  ['setDisputeCounts', () => setDisputeCounts('d', false), 'admin_set_dispute_counts', { p_dispute_id: 'd', p_counts: false }],
  ['setSuspended', () => setSuspended('u', true, 'why'), 'admin_set_suspended', { p_user: 'u', p_suspended: true, p_reason: 'why' }],
  ['closeReport', () => closeReport('r', 'dismissed'), 'admin_close_report', { p_report_id: 'r', p_status: 'dismissed' }],
  ['takeDownListing', () => takeDownListing('l'), 'admin_take_down_listing', { p_listing_id: 'l' }],
]
it.each(calls)('%s calls its function', async (_n, run, fn, args) => {
  expect(await run()).toEqual({ ok: true })
  expect(rpc).toHaveBeenCalledWith(fn, args)
})
it.each(calls)('%s refuses non-admins', async (_n, run) => {
  requireAdmin.mockResolvedValue({ ok: false, error: 'Not authorized.' })
  expect(await run()).toEqual({ ok: false, error: 'Not authorized.' })
  expect(rpc).not.toHaveBeenCalled()
})
describe('explains what went wrong', () => {
  it.each([
    ['already_settled', 'This dispute was already settled. Refresh to see the result.'],
    ['already_closed', 'This report was already closed. Refresh to see the result.'],
    ['cannot_continue', "They can't finish this exchange, because one of them is blocked or suspended. Choose Complete or Cancel."],
    ['confirmed_exchange', 'This book is in a confirmed exchange. Settle that first.'],
    ['sold', 'This book has already been exchanged.'],
    ['is_admin', "Admins can't be suspended. Remove their admin access first."],
    ['fault_required', 'Choose who was at fault first.'],
    ['reason_required', 'Please give a reason.'],
    ['wrong_status', "That isn't possible right now. Refresh and try again."],
    [null, 'Something went wrong. Please try again.'],
  ])('%s', async (s, error) => {
    status = s
    expect(await settleDispute('d', 'completed', 'none', '')).toEqual({ ok: false, error })
  })
})
it('markReportsRead stamps only the given reports', async () => {
  expect(await markReportsRead(['r1'])).toEqual({ ok: true })
  expect(update).toHaveBeenCalledWith({ admin_read_at: expect.any(String) })
  expect(inMock).toHaveBeenCalledWith('id', ['r1'])
  await markReportsRead([])
  expect(update).toHaveBeenCalledTimes(1)
})

describe('reading a chat or a history', () => {
  const reads: [string, () => Promise<any>, string, object, string][] = [
    ['readChat', () => readChat('c'), 'admin_read_chat', { p_conversation_id: 'c' }, 'messages'],
    ['getMemberHistory', () => getMemberHistory('u'), 'admin_member_history', { p_user: 'u' }, 'history'],
  ]
  it.each(reads)('%s returns what the database gives', async (_n, run, fn, args, key) => {
    status = [] as any
    expect(await run()).toEqual({ ok: true, [key]: [] })
    expect(rpc).toHaveBeenCalledWith(fn, args)
  })
  it.each(reads)('%s treats nothing back as a failure, and refuses non-admins', async (_n, run) => {
    status = null
    expect((await run()).ok).toBe(false)
    rpc.mockClear()
    requireAdmin.mockResolvedValue({ ok: false, error: 'Not authorized.' })
    expect(await run()).toEqual({ ok: false, error: 'Not authorized.' })
    expect(rpc).not.toHaveBeenCalled()
  })
})
