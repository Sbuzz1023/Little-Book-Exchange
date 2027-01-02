import { describe, it, expect, vi, beforeEach } from 'vitest'
import { reportContent, blockMember, unblockMember, getBlockPreview } from './safety'

let user: { id: string } | null
let rpcResult: { data: unknown; error: { message: string } | null }
const rpc = vi.fn((..._: unknown[]) => Promise.resolve(rpcResult))
vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({ auth: { getUser: () => Promise.resolve({ data: { user } }) }, rpc: (...a: unknown[]) => rpc(...a) }),
}))
let demo: string | undefined
vi.mock('next/headers', () => ({ cookies: () => ({ get: () => (demo ? { value: demo } : undefined) }) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const notifyDispute = vi.fn((_: string) => Promise.resolve(true))
const notifyReport = vi.fn((_: string) => Promise.resolve(true))
vi.mock('@/lib/disputes/notifyAdmins', () => ({ notifyAdminsOfDispute: (id: string) => notifyDispute(id) }))
vi.mock('@/lib/reports/notifyAdmins', () => ({ notifyAdminsOfReport: (id: string) => notifyReport(id) }))

const REPORT = { kind: 'listing' as const, targetId: 'l1', reason: 'scam' as const, note: 'n' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db')
  user = { id: 'me' }; demo = undefined
  rpcResult = { data: { status: 'ok', id: 'r1', dispute_ids: [] }, error: null }
})

describe('reportContent', () => {
  it('files the report and emails the admins once', async () => {
    expect(await reportContent(REPORT)).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith('file_report', { p_kind: 'listing', p_target_id: 'l1', p_reason: 'scam', p_note: 'n' })
    expect(notifyReport.mock.calls).toEqual([['r1']])
  })
  it.each([
    ['not_found', "That isn't there any more."],
    ['not_allowed', "You can't report this."],
    ['note_required', 'Please tell us what happened.'],
    ['already_open', "You've already reported this. We're looking into it."],
    ['too_many', "You've sent a lot of reports today. Please message support instead."],
    ['invalid_reason', 'Could not send your report. Please try again.'],
  ])('explains %s', async (status, error) => {
    rpcResult = { data: { status }, error: null }
    expect(await reportContent(REPORT)).toEqual({ ok: false, error })
    expect(notifyReport).not.toHaveBeenCalled()
  })
  it('still succeeds when the email fails', async () => {
    notifyReport.mockRejectedValueOnce(new Error('down'))
    expect(await reportContent(REPORT)).toEqual({ ok: true })
  })
  it('passes on a suspension and hides other database errors', async () => {
    rpcResult = { data: null, error: { message: 'Your account is suspended.' } }
    expect(await reportContent(REPORT)).toEqual({ ok: false, error: 'Your account is suspended.' })
    rpcResult = { data: null, error: { message: 'deadlock detected' } }
    expect(await reportContent(REPORT)).toEqual({ ok: false, error: 'Could not send your report. Please try again.' })
  })
})

describe('blockMember', () => {
  it('emails the admins about each dispute it opened', async () => {
    rpcResult = { data: { status: 'ok', dispute_ids: ['d1', 'd2'] }, error: null }
    notifyDispute.mockRejectedValueOnce(new Error('down'))
    expect(await blockMember('them')).toEqual({ ok: true })
    expect(rpc).toHaveBeenCalledWith('block_member', { p_member: 'them' })
    expect(notifyDispute.mock.calls).toEqual([['d1'], ['d2']])
  })
  it.each(['not_allowed', 'not_found'])('explains %s', async (status) => {
    rpcResult = { data: { status }, error: null }
    expect(await blockMember('them')).toEqual({ ok: false, error: "You can't block this member." })
  })
})

it('unblockMember and getBlockPreview call their functions', async () => {
  rpcResult = { data: 'ok', error: null }
  expect(await unblockMember('them')).toEqual({ ok: true })
  rpcResult = { data: { requested: 1, confirmed: 2 }, error: null }
  expect(await getBlockPreview('them')).toEqual({ requested: 1, confirmed: 2 })
  rpcResult = { data: null, error: { message: 'x' } }
  expect(await getBlockPreview('them')).toEqual({ requested: 0, confirmed: 0 })
})

const everyAction: [string, () => Promise<unknown>][] = [
  ['reportContent', () => reportContent(REPORT)], ['blockMember', () => blockMember('t')], ['unblockMember', () => unblockMember('t')],
]
it.each(everyAction)('%s asks signed-out visitors to sign in', async (_n, run) => {
  user = null
  expect(await run()).toEqual({ ok: false, error: 'Please sign in.' })
  expect(rpc).not.toHaveBeenCalled()
})
it.each(everyAction)('%s does nothing in demo mode', async (_n, run) => {
  demo = 'Maya'
  expect(await run()).toEqual({ ok: true })
  expect(rpc).not.toHaveBeenCalled()
})
