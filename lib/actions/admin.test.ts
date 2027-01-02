import { describe, it, expect, vi, beforeEach } from 'vitest'
import { markDisputesRead } from './admin'

const requireAdminMock = vi.fn()
vi.mock('./libraryLocations', () => ({
  requireAdmin: (...args: unknown[]) => requireAdminMock(...args),
}))

let updateResult: { error: unknown }

const updateInMock = vi.fn(() => Promise.resolve(updateResult))
const updateMock = vi.fn(() => ({ in: updateInMock }))

const fromMock = vi.fn(() => ({ update: updateMock }))

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => ({ from: fromMock }),
}))

describe('markDisputesRead', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    requireAdminMock.mockResolvedValue({ ok: true, userId: 'admin-1' })
    updateResult = { error: null }
  })

  it('rejects a non-admin caller', async () => {
    requireAdminMock.mockResolvedValue({ ok: false, error: 'Not authorized.' })
    const result = await markDisputesRead(['dispute-1'])
    expect(result).toEqual({ ok: false, error: 'Not authorized.' })
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('does nothing and succeeds trivially when given an empty list', async () => {
    const result = await markDisputesRead([])
    expect(result).toEqual({ ok: true })
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('stamps admin_read_at for the given dispute ids', async () => {
    const result = await markDisputesRead(['dispute-1', 'dispute-2'])
    expect(result).toEqual({ ok: true })
    expect(updateMock).toHaveBeenCalledWith({ admin_read_at: expect.any(String) })
    expect(updateInMock).toHaveBeenCalledWith('id', ['dispute-1', 'dispute-2'])
  })

  it('returns an error when the update fails', async () => {
    updateResult = { error: { message: 'db exploded' } }
    const result = await markDisputesRead(['dispute-1'])
    expect(result).toEqual({ ok: false, error: 'db exploded' })
  })
})
