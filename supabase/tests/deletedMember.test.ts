// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call } from './harness'

let db: PGlite
beforeAll(async () => { db = await createTestDb() }, 60_000)

const del = (id: string) => db.query('select delete_account($1)', [id])
const count = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows.length
const BOOK = JSON.stringify({ title: 'Persuasion', author: 'Jane Austen', condition: 'Good', city: 'Springfield', ol_work_key: '/works/OL1W' })
const chat = (who: string, convo: string) =>
  asUser(db, who, `insert into messages (conversation_id, sender_id, body) values ($1, $2, 'hi')`, [convo, who])
const upload = (who: string) =>
  asUser(db, who, `insert into storage.objects (bucket_id, name) values ('book-photos', $1)`, [`${who}/a.jpg`])

// A completed exchange whose seller then deletes their account, plus an
// untouched listing from someone else. Calls made "as" the seller afterwards
// stand in for an access token that hasn't expired yet.
async function afterDeletion() {
  const ghost = await createUser(db)
  const other = await createUser(db, { credits: 5 })
  const talked = await seedListing(db, ghost)
  const convo = await seedConversation(db, { listingId: talked, buyerId: other, sellerId: ghost })
  const sold = await seedListing(db, ghost, { status: 'sold' })
  const done = await seedConversation(db, { listingId: sold, buyerId: other, sellerId: ghost, status: 'completed' })
  const bought = await seedListing(db, other, { status: 'sold' })
  const purchase = await seedConversation(db, { listingId: bought, buyerId: ghost, sellerId: other, status: 'completed' })
  const live = await seedListing(db, other)
  await del(ghost)
  return { ghost, other, talked, convo, sold, done, purchase, live }
}
type World = Awaited<ReturnType<typeof afterDeletion>>

describe('a deleted member whose token still works', () => {
  const attempts: [string, (w: World) => Promise<unknown>, string, (w: World) => unknown[]][] = [
    ['create_listing', w => call(db, w.ghost, 'create_listing($1::jsonb)', [BOOK]), `select id from listings where user_id = $1 and status = 'active'`, w => [w.ghost]],
    ['start_conversation', w => call(db, w.ghost, 'start_conversation($1)', [w.live]), 'select id from conversations where buyer_id = $1 and listing_id = $2', w => [w.ghost, w.live]],
    ['start_support_conversation', w => call(db, w.ghost, 'start_support_conversation()'), 'select id from conversations where user_id = $1', w => [w.ghost]],
    ['chat message', w => chat(w.ghost, w.convo), 'select id from messages where conversation_id = $1', w => [w.convo]],
    ['tbr_entries', w => asUser(db, w.ghost, `insert into tbr_entries (user_id, title, author, city, state) values ($1, 'T', 'A', '', '')`, [w.ghost]), 'select id from tbr_entries where user_id = $1', w => [w.ghost]],
    ['saved_listings', w => asUser(db, w.ghost, 'insert into saved_listings (user_id, listing_id) values ($1, $2)', [w.ghost, w.live]), 'select id from saved_listings where user_id = $1', w => [w.ghost]],
    ['reviews', w => asUser(db, w.ghost, 'insert into reviews (conversation_id, seller_id, reviewer_id, rating) values ($1, $2, $3, 1)', [w.purchase, w.other, w.ghost]), 'select id from reviews where reviewer_id = $1', w => [w.ghost]],
    ['file_dispute', w => call(db, w.ghost, 'file_dispute($1, $2)', [w.purchase, 'x']), 'select id from disputes where reporter_id = $1', w => [w.ghost]],
    ['profile update', w => asUser(db, w.ghost, `update profiles set username = 'imback', address = 'x' where id = $1`, [w.ghost]), `select id from profiles where id = $1 and (username is not null or address <> '')`, w => [w.ghost]],
    ['create_notification', w => call(db, w.ghost, `create_notification($1, 'purchase_decision', $2)`, [w.other, w.done]), `select id from notifications where user_id = $1 and type = 'purchase_decision'`, w => [w.other]],
    ['photo upload', w => upload(w.ghost), `select id from storage.objects where name like $1 || '/%'`, w => [w.ghost]],
  ]
  it.each(attempts)('is refused: %s', async (_name, attempt, check, params) => {
    const w = await afterDeletion()
    await attempt(w).catch(() => undefined)
    expect(await count(check, params(w))).toBe(0)
  })

  it('is refused when adding a Reading Trail place', async () => {
    const { ghost } = await afterDeletion()
    await expect(asUser(db, ghost, `insert into library_locations (created_by, type, name, lat, lng) values ($1, 'lfl', 'x', 1, 1)`, [ghost])).rejects.toThrow(/has been deleted/)
  })

  it('cannot delete a removed book, which would erase the other member’s thread', async () => {
    const { ghost, talked, convo } = await afterDeletion()
    await call(db, ghost, 'delete_listing($1)', [talked]).catch(() => undefined)
    expect(await count('select id from conversations where id = $1', [convo])).toBe(1)
  })
})

describe('everyone else', () => {
  it('cannot message a deleted member, but can still read the thread', async () => {
    const { other, ghost, convo, purchase } = await afterDeletion()
    await expect(chat(other, convo)).rejects.toThrow(/row-level security/)
    await expect(chat(other, purchase)).rejects.toThrow(/row-level security/)
    expect(await asUser(db, other, 'select id from conversations where id = $1', [convo])).toHaveLength(1)
    expect(ghost).toBeTruthy()
  })

  it('cannot start a conversation about a deleted member’s book', async () => {
    const { talked, sold } = await afterDeletion()
    const stranger = await createUser(db)
    expect(await call(db, stranger, 'start_conversation($1)', [talked])).toEqual({ status: 'not_found' })
    expect(await call(db, stranger, 'start_conversation($1)', [sold])).toEqual({ status: 'not_found' })
  })

  it('cannot request a removed book, and no credits are held', async () => {
    const { talked, other, live } = await afterDeletion()
    expect(await call(db, other, 'request_book($1)', [talked])).toEqual({ status: 'not_available' })
    const buyer = await createUser(db, { credits: 1 })
    expect(await call(db, buyer, 'request_book($1)', [talked])).toEqual({ status: 'not_available' })
    expect(await call(db, buyer, 'request_book($1)', [live])).toMatchObject({ status: 'ok' })
  })

  it('cannot request a deleted member’s book even if one is somehow still up', async () => {
    const { talked } = await afterDeletion()
    await db.query(`update listings set status = 'active' where id = $1`, [talked])
    const buyer = await createUser(db, { credits: 1 })
    expect(await call(db, buyer, 'request_book($1)', [talked])).toEqual({ status: 'not_available' })
  })

  it('can still hide the old exchange', async () => {
    const { other, done } = await afterDeletion()
    expect(await call(db, other, 'hide_exchange($1)', [done])).toBe('ok')
  })

  it('admins cannot give a deleted member credits or see them in the Users list', async () => {
    const { ghost, other } = await afterDeletion()
    const admin = await createUser(db, { isAdmin: true })
    await expect(call(db, admin, 'admin_update_user_credits($1, 5)', [ghost])).rejects.toThrow('User not found.')
    const ids = (await asUser<{ id: string }>(db, admin, 'select id from admin_list_users()')).map(u => u.id)
    expect(ids).toContain(other)
    expect(ids).not.toContain(ghost)
  })

  it('carries on as normal', async () => {
    const a = await createUser(db)
    const b = await createUser(db)
    const listing = await seedListing(db, a)
    const { id, status } = await call<{ id: string; status: string }>(db, b, 'start_conversation($1)', [listing])
    expect(status).toBe('ok')
    await chat(b, id)
    await chat(a, id)
    expect(await count('select id from messages where conversation_id = $1', [id])).toBe(2)
    expect(await call(db, a, 'create_listing($1::jsonb)', [BOOK])).toMatchObject({ status: 'ok' })
    await asUser(db, a, `update profiles set city = 'Peoria' where id = $1`, [a])
    expect(await count(`select id from profiles where id = $1 and city = 'Peoria'`, [a])).toBe(1)
    await upload(a)
  })
})
