// @vitest-environment node
// What the two account deletion blocks do to a database that already has data
// in it, and what happens when they are run again.
import { describe, it, expect, beforeEach } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTestDb, createUser, seedListing, seedConversation } from './harness'

const schema = readFileSync(join(process.cwd(), 'supabase', 'schema.sql'), 'utf8')
const blocks = schema.slice(schema.indexOf('-- ── Migration: account deletion 1/2'))

let db: PGlite
beforeEach(async () => { db = await createTestDb() }, 60_000)
const del = (id: string) => db.query('select delete_account($1)', [id])

describe('account deletion migration', () => {
  it('removes the sign-in cascade whatever the live constraint is called, so history survives', async () => {
    const seller = await createUser(db)
    const buyer = await createUser(db)
    const listing = await seedListing(db, seller, { status: 'sold' })
    const convo = await seedConversation(db, { listingId: listing, buyerId: buyer, sellerId: seller, status: 'completed' })
    await db.exec('alter table profiles add constraint some_other_name foreign key (id) references auth.users on delete cascade')
    await db.exec(blocks)
    await del(seller)
    expect((await db.query('select id from conversations where id = $1', [convo])).rows).toHaveLength(1)
    expect((await db.query('select id from profiles where id = $1', [seller])).rows).toHaveLength(1)
  })

  it('erases contact details from confirmations sent before messages had a kind, but not typed chat', async () => {
    const seller = await createUser(db)
    const buyer = await createUser(db)
    const convo = await seedConversation(db, { listingId: await seedListing(db, seller), buyerId: buyer, sellerId: seller, status: 'completed' })
    const say = (body: string) => db.query(`insert into messages (conversation_id, sender_id, body) values ($1, $2, $3)`, [convo, seller, body])
    await say('📍 Exchange confirmed! Contact your seller:\n👤 Sam\n📞 3125550100\n📌 Springfield, IL')
    await say("📍 Exchange confirmed! Here's how to connect:\n👤 Sam\n📌 Springfield, IL\n🏠 742 Evergreen Terrace")
    await say('📍 Exchange confirmed! see you at noon')
    await db.exec(blocks)
    await del(seller)
    const bodies = (await db.query<{ body: string }>('select body from messages where conversation_id = $1', [convo])).rows.map(r => r.body)
    expect(bodies.join()).not.toMatch(/Sam|3125550100|Evergreen/)
    expect(bodies).toContain('📍 Exchange confirmed! see you at noon')
  })

  it('run again, does not use up the new number of a member who switched', async () => {
    const id = await createUser(db)
    const verify = (phone: string) => db.query('update auth.users set phone = $2, phone_confirmed_at = now(), email_confirmed_at = now() where id = $1', [id, phone])
    await verify('13125550100')
    for (let i = 0; i < 3; i++) await seedListing(db, id)
    await verify('13125550101')
    await db.exec(blocks)
    expect((await db.query('select * from bonus_claimed_phones')).rows).toHaveLength(1)
  })
})
