// @vitest-environment node
import { it, expect, vi, beforeEach } from 'vitest'
import { POST } from './route'

vi.mock('server-only', () => ({}))
const notify = vi.fn((_: string) => Promise.resolve(true))
vi.mock('@/lib/reports/notifyAdmins', () => ({ notifyAdminsOfReport: (id: string) => notify(id) }))
let auth: { user: { id: string } } | null
vi.mock('@/lib/supabase/fromBearer', () => ({ userFromBearer: () => Promise.resolve(auth) }))
const filters: [string, string][] = []
const query = {
  eq(c: string, v: string) { filters.push([c, v]); return query },
  maybeSingle: () => Promise.resolve({ data: filters.some(([c, v]) => c === 'reporter_id' && v === 'me') ? { id: 'r1' } : null }),
}
vi.mock('@/lib/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({ from: () => ({ select: () => query }) }) }))
const req = () => new Request('http://x', { method: 'POST', body: JSON.stringify({ report_id: 'r1' }) })

beforeEach(() => { notify.mockClear(); filters.length = 0; auth = { user: { id: 'me' } } })
it('emails the admins about a report the caller filed', async () => {
  expect(await (await POST(req())).json()).toEqual({ sent: true })
  expect(filters).toContainEqual(['id', 'r1'])
})
it('refuses a caller without a valid token', async () => {
  auth = null
  expect((await POST(req())).status).toBe(401)
})
it("refuses a report the caller didn't file", async () => {
  auth = { user: { id: 'someone' } }
  expect((await POST(req())).status).toBe(404)
  expect(notify).not.toHaveBeenCalled()
})
