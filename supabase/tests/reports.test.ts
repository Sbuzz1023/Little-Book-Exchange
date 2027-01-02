// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call } from './harness'

let db: PGlite
let admin: string
beforeAll(async () => { db = await createTestDb(); admin = await createUser(db, { isAdmin: true }) }, 60_000)

type Filed = { status: string; id?: string }
const report = (who: string | null, kind: string, target: string, reason = 'harassment', note = '') =>
  call<Filed>(db, who, 'file_report($1, $2, $3, $4)', [kind, target, reason, note])
const row = async (id: string) => (await db.query<Record<string, any>>('select * from reports where id = $1', [id])).rows[0]
const say = (who: string, convo: string, body: string) =>
  asUser(db, who, 'insert into messages (conversation_id, sender_id, body) values ($1, $2, $3)', [convo, who, body])

async function pair(status = 'none', opts: { title?: string } = {}) {
  const [seller, buyer] = [await createUser(db), await createUser(db, { credits: 5 })]
  const listing = await seedListing(db, seller, { title: opts.title, status: status === 'none' ? 'active' : status === 'requested' ? 'pending' : 'sold' })
  return { seller, buyer, listing, convo: await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status }) }
}

describe('file_report', () => {
  it('copies the last 50 typed messages and never the automatic ones', async () => {
    const p = await pair('confirmed')
    await db.query(`insert into messages (conversation_id, sender_id, body, kind) values ($1, $2, '🏠 12 Secret Street', 'confirmation')`, [p.convo, p.seller])
    for (let i = 1; i <= 52; i++) {
      await db.query(`insert into messages (conversation_id, sender_id, body, created_at) values ($1, $2, $3, now() + $4 * interval '1 second')`, [p.convo, i % 2 ? p.seller : p.buyer, `m${i}`, i])
    }
    const r = await report(p.buyer, 'chat', p.convo)
    expect(r.status).toBe('ok')
    const saved = await row(r.id!)
    expect(saved).toMatchObject({ reporter_id: p.buyer, reported_id: p.seller, status: 'open', reason: 'harassment' })
    expect(saved.snapshot.messages).toHaveLength(50)
    expect(saved.snapshot.messages[0]).toMatchObject({ sender: 'reported', body: 'm3' })
    expect(saved.snapshot.messages[49]).toMatchObject({ sender: 'reporter', body: 'm52' })
    expect(JSON.stringify(saved.snapshot)).not.toContain('Secret Street')
  })

  it('copies a listing and a review from the database', async () => {
    const p = await pair('completed', { title: 'Emma' })
    await db.query(`update listings set description = 'nasty', photo_url = 'https://x/1.jpg' where id = $1`, [p.listing])
    const l = await report(p.buyer, 'listing', p.listing)
    expect((await row(l.id!)).snapshot).toEqual({ title: 'Emma', author: 'Frank Herbert', description: 'nasty', bundle_name: null, photos: ['https://x/1.jpg'] })
    const { rows } = await db.query<{ id: string }>(`insert into reviews (conversation_id, seller_id, reviewer_id, rating, text) values ($1, $2, $3, 1, 'mean') returning id`, [p.convo, p.seller, p.buyer])
    const v = await row((await report(p.seller, 'review', rows[0].id)).id!)
    expect(v).toMatchObject({ reported_id: p.buyer, snapshot: { rating: 1, text: 'mean' } })
  })

  it('refuses strangers to a chat, support chats, yourself, signed-out visitors and a bad reason', async () => {
    const p = await pair()
    expect((await report(await createUser(db), 'chat', p.convo)).status).toBe('not_found')
    const { id } = await call<{ id: string }>(db, p.buyer, 'start_support_conversation()')
    expect((await report(p.buyer, 'chat', id)).status).toBe('not_found')
    expect((await report(p.seller, 'listing', p.listing)).status).toBe('not_allowed')
    expect((await report(p.seller, 'member', p.seller)).status).toBe('not_allowed')
    expect((await report(p.seller, 'member', p.buyer, 'boring')).status).toBe('invalid_reason')
    await expect(report(null, 'member', p.buyer)).rejects.toThrow(/permission denied/)
  })

  it('needs a note for other', async () => {
    const p = await pair()
    expect((await report(p.buyer, 'member', p.seller, 'other', '  ')).status).toBe('note_required')
    expect((await report(p.buyer, 'member', p.seller, 'other', 'because')).status).toBe('ok')
  })

  it('allows one open report per thing, and 20 per day', async () => {
    const p = await pair()
    const first = await report(p.buyer, 'member', p.seller)
    expect((await report(p.buyer, 'member', p.seller)).status).toBe('already_open')
    await call(db, admin, `admin_close_report($1, 'dismissed')`, [first.id])
    expect((await report(p.buyer, 'member', p.seller)).status).toBe('ok')
    await db.query(`insert into reports (reporter_id, reported_id, kind, target_id, reason, snapshot)
      select $1, $2, 'member', gen_random_uuid(), 'scam', '{}' from generate_series(1, 18)`, [p.buyer, p.seller])
    expect((await report(p.buyer, 'listing', p.listing)).status).toBe('too_many')
  })

  it('survives the listing, the review and both accounts being deleted', async () => {
    const p = await pair()
    const r = await report(p.buyer, 'listing', p.listing)
    await db.query('delete from listings where id = $1', [p.listing])
    await db.query('select delete_account($1)', [p.buyer])
    await db.query('select delete_account($1)', [p.seller])
    expect((await row(r.id!)).snapshot.title).toBe('Dune')
  })

  it('is invisible to members, including the reporter', async () => {
    const p = await pair()
    const r = await report(p.buyer, 'member', p.seller)
    for (const who of [p.buyer, p.seller]) expect(await asUser(db, who, 'select id from reports')).toEqual([])
    expect(await asUser(db, admin, 'update reports set admin_read_at = now() where id = $1 returning id', [r.id])).toHaveLength(1)
    await expect(asUser(db, admin, `update reports set status = 'dismissed' where id = $1`, [r.id])).rejects.toThrow(/permission denied/)
  })

  it('is refused for suspended members', async () => {
    const p = await pair()
    await db.query('update profiles set suspended_at = now() where id = $1', [p.buyer])
    await expect(report(p.buyer, 'member', p.seller)).rejects.toThrow(/suspended/)
  })
})

describe('admin_close_report', () => {
  it('closes once, and only for admins', async () => {
    const p = await pair()
    const { id } = await report(p.buyer, 'member', p.seller)
    const close = (who: string, s: string) => call(db, who, 'admin_close_report($1, $2)', [id, s])
    expect(await close(p.buyer, 'dismissed')).toBe('not_allowed')
    expect(await close(admin, 'open')).toBe('wrong_status')
    expect(await close(admin, 'actioned')).toBe('ok')
    expect(await close(admin, 'dismissed')).toBe('already_closed')
    expect(await row(id!)).toMatchObject({ status: 'actioned', closed_by: admin })
  })
})

describe('admin_take_down_listing', () => {
  const takeDown = (who: string, id: string) => call(db, who, 'admin_take_down_listing($1)', [id])
  it('takes it down, cancels its request and messages the owner in support', async () => {
    const p = await pair('requested')
    expect(await takeDown(p.buyer, p.listing)).toBe('not_allowed')
    expect(await takeDown(admin, p.listing)).toBe('ok')
    const { rows } = await db.query('select l.status, c.exchange_status from listings l join conversations c on c.listing_id = l.id where l.id = $1', [p.listing])
    expect(rows).toEqual([{ status: 'removed', exchange_status: 'cancelled' }])
    const msgs = await asUser(db, p.seller, `select m.body from messages m join conversations c on c.id = m.conversation_id where c.type = 'admin'`)
    expect(msgs).toEqual([{ body: 'Your listing "Dune" was taken down because it broke our rules. Reply here if you have questions.' }])
    expect(await takeDown(admin, p.listing)).toBe('ok')
    expect((await db.query(`select id from conversations where type = 'admin' and user_id = $1`, [p.seller])).rows).toHaveLength(1)
  })

  it.each(['confirmed', 'completed'])('will not touch a listing whose exchange is %s', async (status) => {
    const p = await pair(status)
    expect(await takeDown(admin, p.listing)).toBe(status === 'confirmed' ? 'confirmed_exchange' : 'sold')
  })
})

describe('admin_member_records', () => {
  const record = async (id: string) =>
    (await asUser<Record<string, unknown>>(db, admin, 'select * from admin_member_records() where user_id = $1', [id]))[0]
  const dispute = async (seller: string, buyer: string) => {
    const convo = await seedConversation(db, { listingId: await seedListing(db, seller, { status: 'sold' }), buyerId: buyer, sellerId: seller, status: 'confirmed' })
    return (await call<{ id: string }>(db, buyer, `file_dispute($1, 'x')`, [convo])).id
  }

  it('counts disputes, and repeats only for different people', async () => {
    const [bad, a, b] = [await createUser(db), await createUser(db), await createUser(db)]
    await dispute(bad, a); const second = await dispute(bad, a)
    expect(await record(bad)).toMatchObject({ disputes_against: 2, disputes_filed: 0, is_repeat: false })
    expect(await record(a)).toMatchObject({ disputes_filed: 2, disputes_against: 0 })
    await dispute(bad, b)
    expect((await record(bad)).is_repeat).toBe(true)
    await call(db, admin, `admin_settle_dispute($1, 'dismissed')`, [second])
    expect(await record(bad)).toMatchObject({ disputes_against: 2, is_repeat: true })
  })

  it('counts reports and blocks, ignoring dismissed reports', async () => {
    const bad = await createUser(db)
    const people = [await createUser(db), await createUser(db), await createUser(db)]
    const r1 = await report(people[0], 'member', bad); await report(people[1], 'member', bad)
    expect(await record(bad)).toMatchObject({ reports_against: 2, is_repeat: true })
    await call(db, admin, `admin_close_report($1, 'dismissed')`, [r1.id])
    expect(await record(bad)).toMatchObject({ reports_against: 1, is_repeat: false })
    for (const p of people) await call(db, p, 'block_member($1)', [bad])
    expect(await record(bad)).toMatchObject({ blocked_by: 3, is_repeat: true })
  })

  it('counts a suspension dispute in the total but not as a person, and shows the suspension', async () => {
    const bad = await createUser(db)
    for (let i = 0; i < 2; i++) {
      await seedConversation(db, { listingId: await seedListing(db, bad, { status: 'sold' }), buyerId: await createUser(db), sellerId: bad, status: 'confirmed' })
    }
    expect((await record(bad)).suspended_at).toBeNull()
    await call(db, admin, `admin_set_suspended($1, true, 'x')`, [bad])
    const r = await record(bad)
    expect(r).toMatchObject({ disputes_against: 2, is_repeat: false })
    expect(r.suspended_at).not.toBeNull()
  })

  it('returns nothing to members', async () => {
    expect(await asUser(db, await createUser(db), 'select * from admin_member_records()')).toEqual([])
  })
})

describe('a listing that was taken down', () => {
  it('can be read only by its owner and admins, and old chats keep the title', async () => {
    const [owner, buyer, admin] = [await createUser(db), await createUser(db), await createUser(db, { isAdmin: true })]
    const listing = await seedListing(db, owner, { bundleBooks: 1 })
    await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: owner })
    expect(await call(db, admin, 'admin_take_down_listing($1)', [listing])).toBe('ok')
    const seen = async (who: string | null) =>
      [(await asUser(db, who, 'select id from listings where id = $1', [listing])).length,
       (await asUser(db, who, 'select id from listing_books where listing_id = $1', [listing])).length]
    expect([await seen(null), await seen(buyer), await seen(owner), await seen(admin)]).toEqual([[0, 0], [0, 0], [1, 1], [1, 1]])
    expect(await asUser(db, buyer, 'select title, visible from my_exchange_books()')).toEqual([{ title: 'Dune', visible: false }])
  })
})
