import { describe, it, expect, vi, beforeEach } from 'vitest'
import { updateProfile, confirmExchange, updateListingStatus } from './actions'

const redirectMock = vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`) })
vi.mock('@/lib/disputes/notifyAdmins', () => ({ notifyAdminsOfDispute: vi.fn(() => Promise.resolve(true)) }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
}))

let updateResult: { error: { code?: string; message?: string } | null }
let selectResult: { data: { phone_verified: boolean } | null; error: unknown }

const eqMock = vi.fn(() => Promise.resolve(updateResult))
const updateMock = vi.fn((_payload: Record<string, unknown>) => ({ eq: eqMock }))

const singleMock = vi.fn(() => Promise.resolve(selectResult))
const selectEqMock = vi.fn(() => ({ single: singleMock }))
const selectMock = vi.fn(() => ({ eq: selectEqMock }))

const rpcCalls: { fn: string; args: Record<string, unknown> }[] = []

const fromMock = vi.fn((table: string) => {
  switch (table) {
    case 'profiles': return { update: updateMock, select: selectMock }
    default: throw new Error(`unexpected table in test: ${table}`)
  }
})
const listingRpcMock = vi.fn((_fn: string, _args?: Record<string, unknown>) => Promise.resolve({ data: 'ok', error: null }))
const getUserMock = vi.fn(() => Promise.resolve({ data: { user: { id: 'user-1' } } }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({
    auth: { getUser: getUserMock },
    from: fromMock,
    rpc: (fn: string, args?: Record<string, unknown>) => {
      if (fn === 'get_my_profile') return { maybeSingle: () => Promise.resolve(selectResult) }
      if (fn === 'delete_listing' || fn === 'set_listing_status') return listingRpcMock(fn, args)
      if (fn === 'confirm_exchange' || fn === 'deny_request') {
        rpcCalls.push({ fn, args: args ?? {} })
        return Promise.resolve({ data: 'ok', error: null })
      }
      throw new Error(`unexpected rpc ${fn}`)
    },
  }),
}))

function buildFormData(fields: Record<string, string>) {
  const fd = new FormData()
  for (const [key, value] of Object.entries(fields)) fd.set(key, value)
  return fd
}

const baseFields = {
  username: 'newname',
  city: 'Chicago',
  state: 'IL',
  phone: '3125550100',
  address: '',
  address_unit: '',
  zip: '',
  share_address: 'true',
  pickup_description: '',
  share_pickup: 'true',
  notify_message: 'true',
  notify_purchase_request: 'true',
  notify_purchase_decision: 'true',
  notify_tbr_match: 'true',
  notify_pickup: 'true',
}

describe('updateProfile', () => {
  beforeEach(() => {
    redirectMock.mockClear()
    fromMock.mockClear()
    updateMock.mockClear()
    eqMock.mockClear()
    selectMock.mockClear()
    selectEqMock.mockClear()
    singleMock.mockClear()
    selectResult = { data: { phone_verified: false }, error: null }
  })

  it('saves the username along with the rest of the profile and redirects to success', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData(baseFields))).rejects.toThrow('REDIRECT:/profile?tab=account&success=1')
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ username: 'newname' }))
  })

  it('preserves casing and strips whitespace from the submitted username, matching signup', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData({ ...baseFields, username: ' New Name ' })))
      .rejects.toThrow('REDIRECT:/profile?tab=account&success=1')
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ username: 'NewName' }))
  })

  it('redirects with a clear message when the username is already taken', async () => {
    updateResult = { error: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_key"' } }
    await expect(updateProfile(buildFormData(baseFields)))
      .rejects.toThrow(`REDIRECT:/profile?tab=account&error=${encodeURIComponent('That username is already taken — try another.')}`)
  })

  it('redirects with a generic message on any other save failure', async () => {
    updateResult = { error: { code: '42501', message: 'permission denied' } }
    await expect(updateProfile(buildFormData(baseFields)))
      .rejects.toThrow(`REDIRECT:/profile?tab=account&error=${encodeURIComponent('Something went wrong saving your changes. Please try again.')}`)
  })

  it('redirects to the Account tab so the banner is actually visible', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData(baseFields))).rejects.toThrow()
    expect(redirectMock).toHaveBeenCalledWith(expect.stringContaining('tab=account'))
  })

  it('saves the phone when it is not yet verified', async () => {
    updateResult = { error: null }
    selectResult = { data: { phone_verified: false }, error: null }
    await expect(updateProfile(buildFormData(baseFields))).rejects.toThrow()
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ phone: '3125550100' }))
  })

  it('never overwrites a verified phone, even if a different value is submitted', async () => {
    updateResult = { error: null }
    selectResult = { data: { phone_verified: true }, error: null }
    await expect(updateProfile(buildFormData({ ...baseFields, phone: '9995550000' })))
      .rejects.toThrow('REDIRECT:/profile?tab=account&success=1')
    const payload = updateMock.mock.calls[0][0]
    expect(payload).not.toHaveProperty('phone')
    // the rest of the profile still saves
    expect(payload).toEqual(expect.objectContaining({ username: 'newname', city: 'Chicago' }))
  })

  it('writes the inverse of the opt-IN announcements toggle to marketing_opt_out', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData({ ...baseFields, marketing_emails: 'true' }))).rejects.toThrow()
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ marketing_opt_out: false }))
  })

  it('opts the user out when the announcements toggle is off (the reversible counterpart to the unsubscribe link)', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData({ ...baseFields, marketing_emails: 'false' }))).rejects.toThrow()
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ marketing_opt_out: true }))
  })

  it('rejects an empty username without touching the database', async () => {
    updateResult = { error: null }
    await expect(updateProfile(buildFormData({ ...baseFields, username: '   ' })))
      .rejects.toThrow(`REDIRECT:/profile?tab=account&error=${encodeURIComponent('Please enter a username.')}`)
    expect(updateMock).not.toHaveBeenCalled()
  })
})

describe('confirmExchange', () => {
  beforeEach(() => { rpcCalls.length = 0 })

  const fields = {
    conversation_id: 'convo-1', address: ' 1 Main St ', address_unit: '', city: 'Springfield', state: 'IL',
    pickup: 'front porch', pickup_mode: 'window', pickup_date: '2026-11-12', pickup_time_start: '15:05', pickup_time_end: '17:00',
  }

  it('sends the pickup details to confirm_exchange and returns to Exchanges', async () => {
    await expect(confirmExchange(buildFormData(fields))).rejects.toThrow('REDIRECT:/profile?tab=exchanges')
    expect(rpcCalls).toEqual([{ fn: 'confirm_exchange', args: {
      p_conversation_id: 'convo-1',
      p_pickup: {
        address: '1 Main St', address_unit: '', city: 'Springfield', state: 'IL', pickup: 'front porch',
        pickup_mode: 'window', pickup_date: '2026-11-12', pickup_time_start: '15:05', pickup_time_end: '17:00',
      },
    } }])
  })

  it('drops a state that is not a real state code', async () => {
    await expect(confirmExchange(buildFormData({ ...fields, state: 'ZZ' }))).rejects.toThrow('REDIRECT:')
    expect((rpcCalls[0].args.p_pickup as Record<string, string>).state).toBe('')
  })
})

describe('updateListingStatus', () => {
  beforeEach(() => { listingRpcMock.mockClear(); redirectMock.mockClear() })

  it('deletes through delete_listing', async () => {
    await expect(updateListingStatus(buildFormData({ id: 'l-1', status: 'delete' }))).rejects.toThrow('REDIRECT:/profile')
    expect(listingRpcMock).toHaveBeenCalledWith('delete_listing', { p_listing_id: 'l-1' })
  })

  it('pauses through set_listing_status', async () => {
    await expect(updateListingStatus(buildFormData({ id: 'l-1', status: 'paused' }))).rejects.toThrow('REDIRECT:/profile')
    expect(listingRpcMock).toHaveBeenCalledWith('set_listing_status', { p_listing_id: 'l-1', p_status: 'paused' })
  })
})

describe('updateProfile — word filter', () => {
  it('shows the offensive-language message for a refused username', async () => {
    selectResult = { data: { phone_verified: false }, error: null }
    updateResult = { error: { code: 'P0001', message: 'Please remove offensive language and try again.' } }
    await expect(updateProfile(buildFormData({ username: 'zorkle' })))
      .rejects.toThrow(`error=${encodeURIComponent('Please remove offensive language and try again.')}`)
  })
})
