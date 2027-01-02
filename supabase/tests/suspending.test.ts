// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call, credits } from './harness'

let db: PGlite
beforeAll(async () => { db = await createTestDb() }, 60_000)

const SUSPENDED = /Your account is suspended\.|row-level security/
const mark = (id: string) => db.query('update profiles set suspended_at = now() where id = $1', [id])
const one = async <T>(sql: string, params: unknown[]) => (await db.query<T>(sql, params)).rows[0]
const say = (who: string, convo: string, body = 'hi') =>
  asUser(db, who, 'insert into messages (conversation_id, sender_id, body) values ($1, $2, $3)', [convo, who, body])
const BOOK = JSON.stringify({ title: 'Persuasion', author: 'Jane Austen', condition: 'Good', city: 'Springfield', ol_work_key: '/works/OL1W' })

async function world() {
  const me = await createUser(db, { credits: 5 })
  const other = await createUser(db, { credits: 5 })
  const mine = await seedListing(db, me)
  const theirs = await seedListing(db, other)
  const chat = await seedConversation(db, { listingId: mine, buyerId: other, sellerId: me })
  const sold = await seedListing(db, other, { status: 'sold' })
  const purchase = await seedConversation(db, { listingId: sold, buyerId: me, sellerId: other, status: 'completed' })
  const due = await seedListing(db, other, { status: 'sold' })
  const pickup = await seedConversation(db, { listingId: due, buyerId: me, sellerId: other, status: 'confirmed' })
  await mark(me)
  return { me, other, mine, theirs, chat, purchase, pickup }
}
type World = Awaited<ReturnType<typeof world>>

describe('a suspended member', () => {
  const attempts: [string, (w: World) => Promise<unknown>][] = [
    ['create_listing', w => call(db, w.me, 'create_listing($1::jsonb)', [BOOK])],
    ['set_listing_status', w => call(db, w.me, `set_listing_status($1, 'paused')`, [w.mine])],
    ['start_conversation', w => call(db, w.me, 'start_conversation($1)', [w.theirs])],
    ['chat message', w => say(w.me, w.chat)],
    ['tbr_entries', w => asUser(db, w.me, `insert into tbr_entries (user_id, title, author, city, state) values ($1, 'T', 'A', '', '')`, [w.me])],
    ['saved_listings', w => asUser(db, w.me, 'insert into saved_listings (user_id, listing_id) values ($1, $2)', [w.me, w.theirs])],
    ['reviews', w => asUser(db, w.me, 'insert into reviews (conversation_id, seller_id, reviewer_id, rating) values ($1, $2, $3, 1)', [w.purchase, w.other, w.me])],
    ['file_dispute', w => call(db, w.me, `file_dispute($1, 'x')`, [w.pickup])],
    ['mark_picked_up', w => call(db, w.me, 'mark_picked_up($1)', [w.pickup])],
    ['hide_exchange', w => call(db, w.me, 'hide_exchange($1)', [w.purchase])],
    ['profile update', w => asUser(db, w.me, `update profiles set username = 'newname' where id = $1`, [w.me])],
    ['lifting their own suspension', w => asUser(db, w.me, 'update profiles set suspended_at = null where id = $1', [w.me])],
    ['Reading Trail place', w => asUser(db, w.me, `insert into library_locations (created_by, type, name, lat, lng) values ($1, 'lfl', 'x', 1, 1)`, [w.me])],
    ['photo upload', w => asUser(db, w.me, `insert into storage.objects (bucket_id, name) values ('book-photos', $1)`, [`${w.me}/a.jpg`])],
  ]
  it.each(attempts)('is refused: %s', async (_name, attempt) => {
    await expect(attempt(await world())).rejects.toThrow(SUSPENDED)
  })

  it('is refused when requesting a book', async () => {
    const w = await world()
    expect(await call(db, w.me, 'request_book($1)', [w.theirs])).toEqual({ status: 'not_allowed' })
  })

  it('can read, use support chat, and mark things seen', async () => {
    const w = await world()
    expect(await asUser(db, w.me, 'select id from conversations where id = $1', [w.chat])).toHaveLength(1)
    const { id } = await call<{ id: string }>(db, w.me, 'start_support_conversation()')
    await say(w.me, id, 'help')
    await db.query(`insert into notifications (user_id, type, entity_id, title, body) values ($1, 'message', $2, 't', 'b')`, [w.me, w.chat])
    expect(await asUser(db, w.me, 'update notifications set read = true where user_id = $1 returning id', [w.me])).not.toHaveLength(0)
    await call(db, w.me, `mark_credits_seen(now() + interval '1 day')`)
    expect((await one<{ ok: boolean }>('select credits_seen_at > now() ok from profiles where id = $1', [w.me])).ok).toBe(true)
  })

  it('can be deleted', async () => {
    const w = await world()
    expect((await one<{ r: string }>('select delete_account($1) r', [w.me])).r).toBe('ok')
  })
})

describe('everyone else', () => {
  it('cannot message or request from them, and is not told why', async () => {
    const w = await world()
    await expect(say(w.other, w.chat)).rejects.toThrow(/row-level security/)
    expect(await call(db, w.other, 'request_book($1)', [w.mine])).toEqual({ status: 'not_available' })
    expect(await call(db, await createUser(db), 'start_conversation($1)', [w.mine])).toEqual({ status: 'not_found' })
    const reasons = await asUser<{ reason: string }>(db, w.other, 'select distinct reason from my_closed_threads()')
    expect(reasons).toEqual([{ reason: 'unavailable' }])
  })

  it('no longer sees them in top readers or gets To Be Read alerts for their books', async () => {
    const star = await createUser(db, { username: 'star' })
    const reader = await createUser(db)
    for (let i = 0; i < 30; i++) await seedListing(db, star)
    const top = async () => (await asUser<{ username: string }>(db, null, 'select username from home_top_readers()')).map(r => r.username)
    expect(await top()).toContain('star')
    await mark(star)
    expect(await top()).not.toContain('star')
    await db.query(`insert into tbr_entries (user_id, title, author, city, state) values ($1, 'Villette', '', '', '')`, [reader])
    await seedListing(db, star, { title: 'Villette' })
    expect((await db.query('select id from notifications where user_id = $1', [reader])).rows).toEqual([])
  })
})

describe('admin_set_suspended', () => {
  let admin: string
  beforeAll(async () => { admin = await createUser(db, { isAdmin: true }) })
  const suspend = (id: string, who = admin, reason: string | null = 'Scams') =>
    call<string>(db, who, 'admin_set_suspended($1, true, $2)', [id, reason])
  const lift = (id: string) => call<string>(db, admin, 'admin_set_suspended($1, false)', [id])
  const status = async (table: 'listings' | 'conversations', id: string) =>
    (await one<{ s: string }>(`select ${table === 'listings' ? 'status' : 'exchange_status'} s from ${table} where id = $1`, [id])).s

  async function exchange(status: string, sellerId?: string, buyerId?: string) {
    const seller = sellerId ?? await createUser(db)
    const buyer = buyerId ?? await createUser(db, { credits: 5 })
    const listing = await seedListing(db, seller, { status: status === 'requested' ? 'pending' : 'sold' })
    return { seller, buyer, listing, convo: await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status }) }
  }

  it('cancels requested exchanges as buyer and as seller, and tells the other member', async () => {
    const me = await createUser(db, { credits: 5 })
    const selling = await exchange('requested', me)
    const buying = await exchange('requested', undefined, me)
    expect(await suspend(me)).toBe('ok')
    for (const e of [selling, buying]) {
      expect(await status('conversations', e.convo)).toBe('cancelled')
      expect(await status('listings', e.listing)).toBe('active')
    }
    const bodies = async (who: string) => (await db.query<{ body: string }>('select body from notifications where user_id = $1', [who])).rows.map(r => r.body)
    expect(await bodies(selling.buyer)).toEqual(['This exchange was cancelled. Your credits are available again.'])
    expect(await bodies(buying.seller)).toEqual(['This exchange was cancelled. Your book is available again.'])
    expect(await bodies(me)).toEqual([])
  })

  it('opens a dispute for each confirmed exchange without one, and holds the credits', async () => {
    const me = await createUser(db, { credits: 5 })
    const fresh = await exchange('confirmed', undefined, me)
    const already = await exchange('confirmed', me)
    await call(db, already.buyer, `file_dispute($1, 'x')`, [already.convo])
    await suspend(me)
    const { rows } = await db.query('select conversation_id, source, reporter_id, against_id, status from disputes where conversation_id = any($1)', [[fresh.convo, already.convo]])
    expect(rows).toHaveLength(2)
    expect(rows).toContainEqual({ conversation_id: fresh.convo, source: 'suspend', reporter_id: null, against_id: me, status: 'open' })
    expect(await credits(db, me)).toBe(5)
  })

  it('hides listings, and lifting brings them back while cancelled exchanges stay cancelled', async () => {
    const me = await createUser(db)
    const paused = await seedListing(db, me, { status: 'paused' })
    const e = await exchange('requested', me)
    await suspend(me)
    expect(await asUser(db, e.buyer, 'select id from listings where user_id = $1', [me])).toEqual([])
    expect(await lift(me)).toBe('ok')
    expect(await asUser(db, e.buyer, 'select id from listings where user_id = $1', [me])).toHaveLength(2)
    expect(await status('listings', paused)).toBe('paused')
    expect(await status('conversations', e.convo)).toBe('cancelled')
    await say(me, e.convo)
  })

  it('changes nothing when suspended twice, and records each suspension', async () => {
    const e = await exchange('confirmed')
    await suspend(e.seller); await suspend(e.seller, admin, 'Again')
    expect((await db.query('select id from disputes where conversation_id = $1', [e.convo])).rows).toHaveLength(1)
    const log = () => asUser(db, admin, 'select reason, lifted_at is not null as lifted from suspensions where user_id = $1', [e.seller])
    expect(await log()).toEqual([{ reason: 'Scams', lifted: false }])
    await lift(e.seller)
    expect(await log()).toEqual([{ reason: 'Scams', lifted: true }])
  })

  it('refuses admins as targets, members as callers, and an empty reason', async () => {
    const [a, b] = [await createUser(db), await createUser(db)]
    expect(await suspend(await createUser(db, { isAdmin: true }))).toBe('is_admin')
    expect(await suspend(a, b)).toBe('not_allowed')
    expect(await suspend(a, admin, '  ')).toBe('reason_required')
    expect(await suspend('00000000-0000-0000-0000-000000000000')).toBe('not_found')
  })

  it('tells the member they are suspended but never why', async () => {
    const me = await createUser(db)
    await suspend(me, admin, 'Secret reason')
    const [profile] = await asUser(db, me, 'select * from get_my_profile()')
    expect(profile.suspended_at).not.toBeNull()
    expect(JSON.stringify(profile)).not.toContain('Secret reason')
    expect(await asUser(db, me, 'select * from suspensions')).toEqual([])
  })

  it('lets them delete their account only once disputes are settled', async () => {
    const e = await exchange('confirmed')
    await suspend(e.seller)
    const del = async () => (await one<{ r: string }>('select delete_account($1) r', [e.seller])).r
    expect(await del()).toBe('open_dispute')
    const { id } = await one<{ id: string }>('select id from disputes where conversation_id = $1', [e.convo])
    await call(db, admin, `admin_settle_dispute($1, 'cancelled')`, [id])
    expect(await del()).toBe('ok')
  })
})

describe('account status is set only by the site', () => {
  it.each(['suspended_at', 'deleted_at'])('an active member cannot set their own %s', async column => {
    const me = await createUser(db)
    await expect(asUser(db, me, `update profiles set ${column} = now() where id = $1`, [me])).rejects.toThrow()
    expect(await one(`select ${column} as at from profiles where id = $1`, [me])).toEqual({ at: null })
  })

  it('still lets members edit their profile', async () => {
    const me = await createUser(db)
    await asUser(db, me, `update profiles set city = 'Peoria' where id = $1`, [me])
    expect(await one('select city from profiles where id = $1', [me])).toEqual({ city: 'Peoria' })
  })

  it('nobody can send another member a notification directly', async () => {
    const [me, other] = [await createUser(db), await createUser(db)]
    const chat = await seedConversation(db, { listingId: await seedListing(db, me), buyerId: other, sellerId: me, status: 'declined' })
    await expect(call(db, me, `create_notification($1, 'purchase_decision', $2)`, [other, chat])).rejects.toThrow(/permission denied/)
  })
})
