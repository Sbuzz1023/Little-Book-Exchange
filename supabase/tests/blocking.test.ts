// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call, credits } from './harness'

let db: PGlite
beforeAll(async () => { db = await createTestDb() }, 60_000)

const block = (blocker: string, blocked: string) =>
  db.query('insert into member_blocks (blocker_id, blocked_id) values ($1, $2)', [blocker, blocked])
const suspend = (id: string) => db.query('update profiles set suspended_at = now() where id = $1', [id])
const listingsSeen = (viewer: string | null, owner: string) =>
  asUser(db, viewer, 'select id from listings where user_id = $1', [owner])
const one = async <T>(sql: string, params: unknown[]) => (await db.query<T>(sql, params)).rows[0]

describe('hiding listings', () => {
  it.each(['blocker', 'blocked'])('hides listings both ways: seen by the %s', async (side) => {
    const [a, b] = [await createUser(db), await createUser(db)]
    await seedListing(db, a); await seedListing(db, b)
    await block(a, b)
    expect(side === 'blocker' ? await listingsSeen(a, b) : await listingsSeen(b, a)).toEqual([])
  })

  it('hides bundle books along with their listing', async () => {
    const [a, b] = [await createUser(db), await createUser(db)]
    const listing = await seedListing(db, a, { bundleBooks: 2 })
    const books = (who: string) => asUser(db, who, 'select id from listing_books where listing_id = $1', [listing])
    expect(await books(b)).toHaveLength(2)
    await block(a, b)
    expect(await books(b)).toEqual([])
  })

  it('still shows them to strangers, signed-out visitors and their owner', async () => {
    const [a, b, c] = [await createUser(db), await createUser(db), await createUser(db)]
    await seedListing(db, a)
    await block(a, b)
    for (const who of [c, null, a]) expect(await listingsSeen(who, a)).toHaveLength(1)
  })

  it('hides a suspended member’s listings from everyone but them and admins', async () => {
    const [a, b, admin] = [await createUser(db), await createUser(db), await createUser(db, { isAdmin: true })]
    await seedListing(db, a)
    await suspend(a)
    for (const who of [b, null]) expect(await listingsSeen(who, a)).toEqual([])
    for (const who of [a, admin]) expect(await listingsSeen(who, a)).toHaveLength(1)
  })

  it('my_exchange_books still returns a hidden book, marked not visible', async () => {
    const [a, b] = [await createUser(db), await createUser(db)]
    const listing = await seedListing(db, a, { title: 'Emma' })
    await seedConversation(db, { listingId: listing, buyerId: b, sellerId: a })
    const mine = () => asUser(db, b, 'select id, title, status, book_count, visible from my_exchange_books()')
    expect(await mine()).toEqual([{ id: listing, title: 'Emma', status: 'active', book_count: 1, visible: true }])
    await block(a, b)
    expect(await mine()).toEqual([{ id: listing, title: 'Emma', status: 'active', book_count: 1, visible: false }])
    expect(await asUser(db, await createUser(db), 'select id from my_exchange_books()')).toEqual([])
  })

  it('leaves exactly one select policy on listings and on listing_books', async () => {
    const { rows } = await db.query(`select tablename, count(*)::int n from pg_policies
      where tablename in ('listings', 'listing_books') and cmd in ('SELECT', 'ALL') group by 1 order by 1`)
    expect(rows).toEqual([{ tablename: 'listing_books', n: 1 }, { tablename: 'listings', n: 1 }])
  })

  it('members can read only blocks they made, and cannot write any', async () => {
    const [a, b] = [await createUser(db), await createUser(db)]
    await block(a, b)
    expect(await asUser(db, a, 'select blocked_id from member_blocks')).toEqual([{ blocked_id: b }])
    expect(await asUser(db, b, 'select blocked_id from member_blocks')).toEqual([])
    await expect(asUser(db, b, 'insert into member_blocks (blocker_id, blocked_id) values ($1, $2)', [b, a])).rejects.toThrow(/row-level security/)
    expect(await asUser(db, a, 'delete from member_blocks returning blocked_id')).toEqual([])
  })

  it('members cannot read suspended_at', async () => {
    const a = await createUser(db)
    await expect(asUser(db, a, 'select suspended_at from profiles')).rejects.toThrow(/permission denied/)
  })
})
