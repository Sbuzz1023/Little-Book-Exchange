// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call, credits } from './harness'

let db: PGlite
let admin: string
beforeAll(async () => { db = await createTestDb(); admin = await createUser(db, { isAdmin: true }) }, 60_000)

async function disputed() {
  const [seller, buyer] = [await createUser(db), await createUser(db, { credits: 5 })]
  const convo = await seedConversation(db, { listingId: await seedListing(db, seller, { status: 'sold' }), buyerId: buyer, sellerId: seller, status: 'confirmed' })
  const { id } = await call<{ id: string }>(db, buyer, `file_dispute($1, 'x')`, [convo])
  return { seller, buyer, id }
}
const settle = (who: string | null, id: string, outcome: string, fault: string | null, note = '') =>
  call(db, who, 'admin_settle_with_fault($1, $2, $3, $4)', [id, outcome, fault, note])
const setFault = (who: string | null, id: string, fault: string | null, note = '') =>
  call(db, who, 'admin_set_dispute_fault($1, $2, $3)', [id, fault, note])
const saved = async (id: string) => (await db.query<any>('select fault, note, decided_by from dispute_faults where dispute_id = $1', [id])).rows[0]
const status = async (id: string) => (await db.query<any>('select status from disputes where id = $1', [id])).rows[0].status

describe('admin_settle_with_fault', () => {
  it('settles and records fault, whoever gets the credits', async () => {
    const d = await disputed()
    expect(await settle(admin, d.id, 'completed', 'seller', '  Book was damaged ')).toBe('ok')
    expect(await credits(db, d.seller)).toBe(1)
    expect(await saved(d.id)).toEqual({ fault: 'seller', note: 'Book was damaged', decided_by: admin })
  })

  it('settles nothing without a valid choice', async () => {
    const d = await disputed()
    for (const bad of [null, 'nobody']) expect(await settle(admin, d.id, 'completed', bad)).toBe('fault_required')
    expect(await status(d.id)).toBe('open')
  })

  it('records nothing when settling is refused', async () => {
    const d = await disputed()
    expect(await settle(admin, d.id, 'closed', 'buyer')).toBe('wrong_status')
    expect(await saved(d.id)).toBeUndefined()
    await settle(admin, d.id, 'cancelled', 'none')
    expect(await settle(admin, d.id, 'completed', 'buyer')).toBe('already_settled')
    expect((await saved(d.id)).fault).toBe('none')
  })
})

describe('admin_set_dispute_fault', () => {
  it('marks or changes a settled dispute, including ones settled before this existed', async () => {
    const d = await disputed()
    expect(await setFault(admin, d.id, 'buyer')).toBe('wrong_status')
    await call(db, admin, `admin_settle_dispute($1, 'cancelled')`, [d.id])
    for (const fault of ['buyer', 'both']) {
      expect(await setFault(admin, d.id, fault)).toBe('ok')
      expect((await saved(d.id)).fault).toBe(fault)
    }
    expect(await setFault(admin, d.id, null)).toBe('fault_required')
    expect(await setFault(admin, '00000000-0000-0000-0000-000000000000', 'buyer')).toBe('not_found')
  })
})

it('members can neither see nor set fault, even on a dispute they filed', async () => {
  const d = await disputed()
  await settle(admin, d.id, 'completed', 'seller', 'private')
  for (const who of [d.buyer, d.seller, null]) expect(await asUser(db, who, 'select * from dispute_faults')).toEqual([])
  expect(await asUser(db, admin, 'select fault from dispute_faults where dispute_id = $1', [d.id])).toEqual([{ fault: 'seller' }])
  expect(await setFault(d.buyer, d.id, 'none')).toBe('not_allowed')
  expect(await settle(d.buyer, d.id, 'completed', 'none')).toBe('not_allowed')
  await expect(asUser(db, d.buyer, `insert into dispute_faults (dispute_id, fault) values ($1, 'none')`, [d.id])).rejects.toThrow(/permission denied/)
  await expect(asUser(db, admin, `update dispute_faults set fault = 'none'`)).rejects.toThrow(/permission denied/)
  await expect(setFault(null, d.id, 'none')).rejects.toThrow(/permission denied/)
  await expect(settle(null, d.id, 'completed', 'none')).rejects.toThrow(/permission denied/)
})

it('admin_change_report_result switches a closed report only', async () => {
  const d = await disputed()
  const { id } = await call<{ id: string }>(db, d.buyer, `file_report('member', $1, 'scam', 'x')`, [d.seller])
  const change = (who: string | null, to: string) => call(db, who, 'admin_change_report_result($1, $2)', [id, to])
  expect(await change(admin, 'dismissed')).toBe('wrong_status')
  await call(db, admin, `admin_close_report($1, 'actioned')`, [id])
  expect(await change(d.seller, 'dismissed')).toBe('not_allowed')
  expect(await change(admin, 'open')).toBe('wrong_status')
  expect(await change(admin, 'dismissed')).toBe('ok')
  expect((await db.query('select status from reports where id = $1', [id])).rows).toEqual([{ status: 'dismissed' }])
  await expect(change(null, 'actioned')).rejects.toThrow(/permission denied/)
})
