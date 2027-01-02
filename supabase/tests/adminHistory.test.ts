// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call } from './harness'

let db: PGlite
let admin: string
beforeAll(async () => { db = await createTestDb(); admin = await createUser(db, { isAdmin: true }) }, 60_000)

async function chat(status = 'confirmed') {
  const [seller, buyer] = [await createUser(db), await createUser(db, { credits: 5 })]
  const listing = await seedListing(db, seller, { status: 'sold' })
  const convo = await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status })
  for (const [who, body] of [[buyer, 'Is Saturday ok?'], [seller, 'Yes, noon.']]) {
    await asUser(db, who, 'insert into messages (conversation_id, sender_id, body) values ($1, $2, $3)', [convo, who, body])
  }
  return { seller, buyer, listing, convo }
}
const read = (who: string | null, convo: string) =>
  call<{ sender_id: string; body: string; kind: string }[] | null>(db, who, 'admin_read_chat($1)', [convo])

describe('admin_read_chat', () => {
  it('gives an admin nothing for a chat with no dispute or report', async () => {
    expect(await read(admin, (await chat()).convo)).toBeNull()
  })

  it('opens the whole chat, in order, once there is a dispute', async () => {
    const c = await chat()
    await call(db, c.buyer, `file_dispute($1, 'x')`, [c.convo])
    const messages = (await read(admin, c.convo))!
    expect(messages.map(m => [m.sender_id, m.body, m.kind])).toEqual([[c.buyer, 'Is Saturday ok?', 'chat'], [c.seller, 'Yes, noon.', 'chat']])
  })

  it('opens when the chat was reported, but not when only the member was', async () => {
    const c = await chat()
    await call(db, c.buyer, `file_report('member', $1, 'scam', 'x')`, [c.seller])
    expect(await read(admin, c.convo)).toBeNull()
    await call(db, c.buyer, `file_report('chat', $1, 'scam', 'x')`, [c.convo])
    expect(await read(admin, c.convo)).toHaveLength(2)
  })

  it('gives members nothing, even for their own chat, and refuses visitors', async () => {
    const c = await chat()
    await call(db, c.buyer, `file_dispute($1, 'x')`, [c.convo])
    for (const who of [c.buyer, c.seller]) expect(await read(who, c.convo)).toBeNull()
    await expect(read(null, c.convo)).rejects.toThrow(/permission denied/)
  })
})

describe('admin_member_history', () => {
  type History = { credits: any[]; exchanges: any[] }
  const history = (who: string | null, user: string) => call<History | null>(db, who, 'admin_member_history($1)', [user])

  it('lists credit changes and exchanges, newest first', async () => {
    const c = await chat()
    await db.query(`update conversations set exchange_status = 'completed', completed_at = now() where id = $1`, [c.convo])
    const other = await seedConversation(db, { listingId: await seedListing(db, c.buyer), buyerId: c.seller, sellerId: c.buyer, status: 'requested' })
    await db.query(`update conversations set created_at = now() - interval '3 days' where id = $1`, [other])
    const names = Object.fromEntries((await db.query<any>('select id, username from profiles')).rows.map(r => [r.id, r.username]))

    const buyer = (await history(admin, c.buyer))!
    expect(buyer.credits[0]).toMatchObject({ amount: -1, reason: 'purchase_spent', title: 'Dune' })
    expect(buyer.exchanges).toMatchObject([
      { role: 'buyer', other: names[c.seller], title: 'Dune', status: 'completed' },
      { role: 'seller', other: names[c.seller], title: 'Dune', status: 'requested' },
    ])
    expect((await history(admin, c.seller))!.credits[0]).toMatchObject({ amount: 1, reason: 'sale_earned' })
  })

  it('leaves out chats where nothing was requested, and is empty for a new member', async () => {
    const c = await chat('none')
    expect((await history(admin, c.seller))!.exchanges).toEqual([])
    const fresh = await history(admin, await createUser(db))
    expect(fresh!.exchanges).toEqual([])
  })

  it('gives members nothing, even about themselves, and refuses visitors', async () => {
    const c = await chat()
    expect(await history(c.buyer, c.buyer)).toBeNull()
    await expect(history(null, c.buyer)).rejects.toThrow(/permission denied/)
  })
})
