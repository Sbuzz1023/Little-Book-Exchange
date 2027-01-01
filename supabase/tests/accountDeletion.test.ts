// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call } from './harness'

let db: PGlite
beforeAll(async () => { db = await createTestDb() }, 60_000)

type Marks = { buyerMarked?: boolean; sellerMarked?: boolean }
type Opts = Marks & { status?: string; bundleBooks?: number; buyerCredits?: number; seller?: string; buyer?: string; title?: string }

// An exchange in the given state, with the listing status the real flow leaves it in.
async function exchange(opts: Opts = {}) {
  const seller = opts.seller ?? await createUser(db, { credits: 0 })
  const buyer = opts.buyer ?? await createUser(db, { credits: opts.buyerCredits ?? 5 })
  const status = opts.status ?? 'confirmed'
  const listing = await seedListing(db, seller, {
    status: status === 'requested' ? 'pending' : status === 'none' || status === 'declined' ? 'active' : 'sold',
    bundleBooks: opts.bundleBooks, title: opts.title,
  })
  const convo = await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status })
  await db.query(
    `update conversations set buyer_picked_up_at = case when $2 then now() end, seller_picked_up_at = case when $3 then now() end where id = $1`,
    [convo, !!opts.buyerMarked, !!opts.sellerMarked])
  return { seller, buyer, listing, convo }
}

// leaver, buyer marked pickup, seller marked pickup, does the exchange complete?
const HANDOVER: ['buyer' | 'seller', boolean, boolean, boolean][] = [
  ['buyer', false, false, false], ['buyer', true, false, true], ['buyer', false, true, true], ['buyer', true, true, true],
  ['seller', false, false, false], ['seller', true, false, true], ['seller', false, true, false], ['seller', true, true, true],
]

type Summary = { blocker: string | null; dispute_title: string | null; credits: number; cancelling: number; completing: number; books: number }
const summary = (id: string) => call<Summary>(db, id, 'account_deletion_summary()')

describe('account_deletion_summary', () => {
  it.each(HANDOVER)('%s leaves, buyer marked %s, seller marked %s → completes %s', async (leaver, buyerMarked, sellerMarked, completes) => {
    const ex = await exchange({ buyerMarked, sellerMarked })
    expect(await summary(ex[leaver])).toMatchObject({ blocker: null, completing: completes ? 1 : 0, cancelling: completes ? 0 : 1 })
  })

  it('counts a requested exchange as cancelling, and ignores finished ones', async () => {
    const { buyer } = await exchange({ status: 'requested' })
    await exchange({ buyer, status: 'completed' })
    await exchange({ buyer, status: 'declined' })
    await exchange({ buyer, status: 'none' })
    expect(await summary(buyer)).toEqual({ blocker: null, dispute_title: null, credits: 5, cancelling: 1, completing: 0, books: 0 })
  })

  it('counts books coming down', async () => {
    const seller = await createUser(db)
    await seedListing(db, seller, { status: 'active' })
    await seedListing(db, seller, { status: 'paused' })
    await exchange({ seller, status: 'requested' })
    await exchange({ seller, status: 'confirmed' })                     // will cancel
    await exchange({ seller, status: 'confirmed', buyerMarked: true })  // will complete
    await exchange({ seller, status: 'completed' })
    expect((await summary(seller)).books).toBe(4)
  })

  it('reports an open dispute with the book title, whoever filed it', async () => {
    const { buyer, seller, convo } = await exchange({ title: 'Emma' })
    const { rows } = await db.query<{ id: string }>(`insert into disputes (conversation_id, reporter_id, message) values ($1, $2, 'x') returning id`, [convo, buyer])
    expect(await summary(seller)).toMatchObject({ blocker: 'open_dispute', dispute_title: 'Emma' })
    expect(await summary(buyer)).toMatchObject({ blocker: 'open_dispute', dispute_title: 'Emma' })
    await db.query(`update disputes set status = 'resolved' where id = $1`, [rows[0].id])
    expect(await summary(seller)).toMatchObject({ blocker: null, dispute_title: null })
  })

  it('reports admin for an admin account', async () => {
    expect((await summary(await createUser(db, { isAdmin: true }))).blocker).toBe('admin')
  })

  it('returns nothing to a signed-out visitor', async () => {
    expect(await call(db, null, 'account_deletion_summary()').catch(() => null)).toBeNull()
  })

  it('lets everyone read deleted_at but not photos_purged_at', async () => {
    const id = await createUser(db)
    expect(await asUser(db, null, 'select deleted_at from profiles where id = $1', [id])).toEqual([{ deleted_at: null }])
    await expect(asUser(db, id, 'select photos_purged_at from profiles where id = $1', [id])).rejects.toThrow(/permission denied/)
  })
})
