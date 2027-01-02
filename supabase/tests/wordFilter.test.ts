// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call } from './harness'

let db: PGlite
beforeAll(async () => {
  db = await createTestDb()
  await db.query(`insert into lbe_private.blocked_words (word) values ('zorkle')`)
}, 60_000)

const REFUSED = /Please remove offensive language and try again\./
const book = (extra: object) => JSON.stringify({ title: 'Persuasion', author: 'Jane Austen', condition: 'Good', city: 'Springfield', ol_work_key: '/works/OL1W', ...extra })
const say = (who: string, convo: string, body: string) =>
  asUser(db, who, 'insert into messages (conversation_id, sender_id, body) values ($1, $2, $3)', [convo, who, body])

async function exchange(status = 'completed') {
  const [seller, buyer] = [await createUser(db), await createUser(db)]
  const listing = await seedListing(db, seller, { status: 'sold' })
  return { seller, buyer, listing, convo: await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status }) }
}
const place = (who: string, name: string, description: string) =>
  asUser(db, who, `insert into library_locations (created_by, type, name, description, lat, lng) values ($1, 'lfl', $2, $3, 1, 1)`, [who, name, description])

describe('word filter', () => {
  const places: [string, (text: string) => Promise<unknown>][] = [
    ['listing description', async t => call(db, await createUser(db), 'create_listing($1::jsonb)', [book({ description: t })])],
    ['bundle name', async t => call(db, await createUser(db), 'create_listing($1::jsonb, $2::jsonb)', [
      book({ is_bundle: 'true', bundle_name: t }), JSON.stringify([{ title: 'Emma', author: 'Jane Austen', ol_work_key: '/works/OL2W' }])])],
    ['review', async t => { const e = await exchange(); return asUser(db, e.buyer, 'insert into reviews (conversation_id, seller_id, reviewer_id, rating, text) values ($1, $2, $3, 1, $4)', [e.convo, e.seller, e.buyer, t]) }],
    ['username', async t => createUser(db, { username: t })],
    ['new username', async t => { const id = await createUser(db); return asUser(db, id, 'update profiles set username = $2 where id = $1', [id, t]) }],
    ['chat', async t => { const e = await exchange(); return say(e.buyer, e.convo, t) }],
    ['place name', async t => place(await createUser(db), t, '')],
    ['place description', async t => place(await createUser(db), 'Box', t)],
  ]
  it.each(places)('refuses it in a %s, whatever the letter case', async (_name, attempt) => {
    await expect(attempt('you ZORKLE!')).rejects.toThrow(REFUSED)
  })
  it.each(places)('allows ordinary words in a %s', async (_name, attempt) => {
    await attempt(`zorkles are fine ${Math.random()}`)
  })

  it('allows it in titles, authors and support chats', async () => {
    const me = await createUser(db)
    expect(await call(db, me, 'create_listing($1::jsonb)', [book({ title: 'The Zorkle', author: 'A Zorkle' })])).toMatchObject({ status: 'ok' })
    const { id } = await call<{ id: string }>(db, me, 'start_support_conversation()')
    await say(me, id, 'They called me a zorkle')
  })

  it('does not stop unrelated edits to older content that contains it', async () => {
    const me = await createUser(db)
    const listing = await seedListing(db, me)
    await db.exec('alter table listings disable trigger refuse_blocked_words_trigger')
    await db.query(`update listings set description = 'zorkle' where id = $1`, [listing])
    await db.exec('alter table listings enable trigger refuse_blocked_words_trigger')
    expect(await call(db, me, `set_listing_status($1, 'paused')`, [listing])).toBe('ok')
    expect((await db.query<{ r: string }>('select delete_account($1) r', [me])).rows[0].r).toBe('ok')
  })

  it('never stops an automatic message', async () => {
    const e = await exchange('requested')
    expect(await call(db, e.seller, 'confirm_exchange($1, $2::jsonb)', [e.convo, JSON.stringify({ pickup_mode: 'anytime', city: 'X', pickup: 'zorkle' })])).toBe('ok')
  })

  it('username_allowed answers for signed-out visitors, and members cannot read the list', async () => {
    expect(await call(db, null, 'username_allowed($1)', ['Zorkle'])).toBe(false)
    expect(await call(db, null, 'username_allowed($1)', ['bookworm'])).toBe(true)
    await expect(asUser(db, await createUser(db), 'select * from lbe_private.blocked_words')).rejects.toThrow(/permission denied/)
  })
})
