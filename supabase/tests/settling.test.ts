// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call, credits } from './harness'

let db: PGlite
let admin: string
beforeAll(async () => { db = await createTestDb(); admin = await createUser(db, { isAdmin: true }) }, 60_000)

const one = async <T = Record<string, unknown>>(sql: string, params: unknown[]) => (await db.query<T>(sql, params)).rows[0]
const settle = (id: string, outcome: string, who = admin) => call<string>(db, who, 'admin_settle_dispute($1, $2)', [id, outcome])
const convoRow = (id: string) => one('select exchange_status, cancel_reason from conversations where id = $1', [id])
const both = async (d: { buyer: string; seller: string }) => [await credits(db, d.buyer), await credits(db, d.seller)]

type Marks = 'none' | 'buyer' | 'seller' | 'both'
const MARKS: [Marks, number][] = (['none', 'buyer', 'seller', 'both'] as const).flatMap(m => [[m, 1], [m, 72]] as [Marks, number][])

async function disputed(marks: Marks = 'none', hoursAgo = 1, opts: { books?: number; status?: string } = {}) {
  const [seller, buyer] = [await createUser(db), await createUser(db, { credits: 5 })]
  const listing = await seedListing(db, seller, { status: 'sold', bundleBooks: (opts.books ?? 1) - 1 })
  const convo = await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status: opts.status ?? 'confirmed' })
  for (const who of ['buyer', 'seller'] as const) {
    if (marks === who || marks === 'both') {
      await db.query(`update conversations set ${who}_picked_up_at = now() - $2 * interval '1 hour' where id = $1`, [convo, hoursAgo])
    }
  }
  const { id } = await call<{ id: string }>(db, buyer, `file_dispute($1, 'problem')`, [convo])
  return { seller, buyer, listing, convo, id }
}

describe('admin_settle_dispute', () => {
  it.each(MARKS)('completed pays the seller whatever the marks (%s, %i hours ago)', async (marks, hours) => {
    const d = await disputed(marks, hours)
    expect(await settle(d.id, 'completed')).toBe('ok')
    expect((await convoRow(d.convo)).exchange_status).toBe('completed')
    expect(await both(d)).toEqual([4, 1])
    expect(await one('select status, outcome, settled_by, counts from disputes where id = $1', [d.id]))
      .toEqual({ status: 'resolved', outcome: 'completed', settled_by: admin, counts: true })
  })

  it.each(MARKS)('cancelled moves no credits and pauses the book (%s, %i hours ago)', async (marks, hours) => {
    const d = await disputed(marks, hours)
    expect(await settle(d.id, 'cancelled')).toBe('ok')
    expect(await convoRow(d.convo)).toEqual({ exchange_status: 'cancelled', cancel_reason: 'admin' })
    expect(await both(d)).toEqual([5, 0])
    expect((await one('select lbe_held_credits($1, null) n', [d.buyer])).n).toBe(0)
    expect((await one('select status from listings where id = $1', [d.listing])).status).toBe('paused')
  })

  it('moves or releases every credit of a bundle', async () => {
    const paid = await disputed('none', 1, { books: 3 })
    await settle(paid.id, 'completed')
    expect(await both(paid)).toEqual([2, 3])
    const cancelled = await disputed('none', 1, { books: 3 })
    expect((await one('select lbe_held_credits($1, null) n', [cancelled.buyer])).n).toBe(3)
    await settle(cancelled.id, 'cancelled')
    expect((await one('select lbe_held_credits($1, null) n', [cancelled.buyer])).n).toBe(0)
  })

  it.each(['buyer', 'seller'] as const)('dismissed with one old mark (%s) waits a fresh 48 hours', async (who) => {
    const d = await disputed(who, 72)
    expect(await settle(d.id, 'dismissed')).toBe('ok')
    expect((await convoRow(d.convo)).exchange_status).toBe('confirmed')
    expect((await one('select resolve_pickup($1) r', [d.convo])).r).toBe('waiting')
    await db.query(`update conversations set pickup_clock_at = now() - interval '49 hours' where id = $1`, [d.convo])
    expect((await one('select resolve_pickup($1) r', [d.convo])).r).toBe('completed_auto_timeout')
  })

  it('dismissed with no marks carries on, and with both marks completes', async () => {
    const none = await disputed('none')
    await settle(none.id, 'dismissed')
    expect((await convoRow(none.convo)).exchange_status).toBe('confirmed')
    expect((await one('select counts from disputes where id = $1', [none.id])).counts).toBe(false)
    const marked = await disputed('both')
    await settle(marked.id, 'dismissed')
    expect((await convoRow(marked.convo)).exchange_status).toBe('completed')
  })

  it('refuses dismissed if the pair is blocked or either is suspended', async () => {
    const blocked = await disputed()
    await call(db, blocked.seller, 'block_member($1)', [blocked.buyer])
    expect(await settle(blocked.id, 'dismissed')).toBe('cannot_continue')
    const suspended = await disputed()
    await db.query('update profiles set suspended_at = now() where id = $1', [suspended.buyer])
    expect(await settle(suspended.id, 'dismissed')).toBe('cannot_continue')
    expect((await one('select status from disputes where id = $1', [suspended.id])).status).toBe('open')
  })

  it('allows only closed or dismissed when the exchange is not confirmed', async () => {
    const d = await disputed('none', 1, { status: 'completed' })
    for (const o of ['completed', 'cancelled', 'nonsense']) expect(await settle(d.id, o)).toBe('wrong_status')
    expect(await settle(d.id, 'closed')).toBe('ok')
    expect(await settle((await disputed()).id, 'closed')).toBe('wrong_status')
    expect(await settle((await disputed('none', 1, { status: 'completed' })).id, 'dismissed')).toBe('ok')
  })

  it('does nothing the second time', async () => {
    const d = await disputed()
    await settle(d.id, 'completed')
    for (const o of ['completed', 'cancelled']) expect(await settle(d.id, o)).toBe('already_settled')
    expect(await both(d)).toEqual([4, 1])
  })

  it.each([['completed', 'pickup', 'Exchange settled'], ['cancelled', 'purchase_decision', 'Exchange cancelled']])(
    'tells both members it was %s even with notifications off', async (outcome, type, title) => {
      const d = await disputed()
      await db.query('update profiles set notify_pickup = false, notify_purchase_decision = false where id in ($1, $2)', [d.buyer, d.seller])
      await settle(d.id, outcome)
      for (const who of [d.buyer, d.seller]) {
        expect((await db.query('select title from notifications where user_id = $1 and type = $2', [who, type])).rows).toEqual([{ title }])
      }
      expect(await asUser(db, d.seller, 'select settled, is_open from my_disputed_exchanges()')).toEqual([{ settled: outcome === 'completed', is_open: false }])
    })

  it('is the only way an exchange with an open dispute can end', async () => {
    const d = await disputed('both', 72)
    expect((await one('select resolve_pickup($1) r', [d.convo])).r).toBe('blocked_dispute')
  })

  it('admin_set_dispute_counts works on settled disputes only', async () => {
    const d = await disputed()
    const set = (v: boolean) => call(db, admin, 'admin_set_dispute_counts($1, $2)', [d.id, v])
    expect(await set(false)).toBe('wrong_status')
    await settle(d.id, 'cancelled')
    expect(await set(false)).toBe('ok')
    expect((await one('select counts from disputes where id = $1', [d.id])).counts).toBe(false)
  })

  it('refuses members', async () => {
    const d = await disputed()
    expect(await settle(d.id, 'completed', d.seller)).toBe('not_allowed')
    expect(await call(db, d.seller, 'admin_set_dispute_counts($1, false)', [d.id])).toBe('not_allowed')
    expect(await settle('00000000-0000-0000-0000-000000000000', 'completed')).toBe('not_found')
  })
})

describe('the "settled by our team" label', () => {
  it('is only for an exchange our team completed', async () => {
    const [seller, buyer] = [await createUser(db), await createUser(db)]
    const convo = await seedConversation(db, { listingId: await seedListing(db, seller, { status: 'sold' }), buyerId: buyer, sellerId: seller, status: 'completed' })
    const settledAs = (outcome: string, at: string) => db.query(
      `insert into disputes (conversation_id, reporter_id, message, status, outcome, created_at, resolved_at) values ($1, $2, 'x', 'resolved', $3, $4, now())`, [convo, buyer, outcome, at])
    const label = async () => (await asUser<{ settled: boolean }>(db, buyer, 'select settled from my_disputed_exchanges()'))[0].settled
    await settledAs('cancelled', '2026-12-01') // then requested again and finished normally
    expect(await label()).toBe(false)
    await settledAs('completed', '2026-12-02')
    await settledAs('closed', '2026-12-03')
    expect(await label()).toBe(true)
  })
})
