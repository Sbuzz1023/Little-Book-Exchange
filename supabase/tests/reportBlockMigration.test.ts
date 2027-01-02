// @vitest-environment node
// What the report, block and suspend migration does to a database that already
// has data in it, and what happens when it is run again.
import { it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { asUser, call, createTestDb, createUser, credits, seedConversation, seedListing } from './harness'

const MARK = '-- ── Migration: report, block, suspend'
const schema = readFileSync(join(process.cwd(), 'supabase', 'schema.sql'), 'utf8')
const block = schema.slice(schema.indexOf(MARK))

let db: PGlite
let seller: string, buyer: string, admin: string, confirmed: string
// Everything about the older rows that the migration must leave alone.
const old = async () => ({
  disputes: (await db.query('select id, conversation_id, reporter_id, message, status, created_at, resolved_at from disputes order by message')).rows,
  conversations: (await db.query('select id, listing_id, buyer_id, seller_id, exchange_status, completed_at from conversations order by id')).rows,
  listings: (await db.query('select id, title, status from listings order by id')).rows,
  credits: [await credits(db, seller), await credits(db, buyer)],
})
let before: Awaited<ReturnType<typeof old>>

beforeAll(async () => {
  db = await createTestDb({ upTo: MARK })
  ;[seller, buyer, admin] = [await createUser(db, { credits: 2 }), await createUser(db, { credits: 5 }), await createUser(db, { isAdmin: true })]
  const convo = async (status: string, listing: string) =>
    seedConversation(db, { listingId: await seedListing(db, seller, { status: listing }), buyerId: buyer, sellerId: seller, status })
  await convo('cancelled', 'paused')
  const completed = await convo('completed', 'sold')
  confirmed = await convo('confirmed', 'pending')
  for (const [id, status] of [[confirmed, 'open'], [completed, 'resolved'], [completed, 'unresolved']]) {
    await db.query(`insert into disputes (conversation_id, reporter_id, message, status, resolved_at) values ($1, $2, $3, $3, case when $3 <> 'open' then now() end)`, [id, buyer, status])
  }
  before = await old()
}, 120_000)

it.each(['first time', 'run again'])('leaves existing rows as they were (%s)', async () => {
  await db.exec(block)
  expect(await old()).toEqual(before)
  const { rows } = await db.query('select distinct source, outcome, counts from disputes')
  expect(rows).toEqual([{ source: 'member', outcome: null, counts: true }])
})

it('keeps blocks, reports and words when run again', async () => {
  await db.query(`insert into lbe_private.blocked_words values ('zorkle') on conflict do nothing`)
  const other = await createUser(db)
  await call(db, other, 'block_member($1)', [seller])
  await call(db, other, `file_report('member', $1, 'scam', '')`, [buyer])
  await db.exec(block)
  const count = async (t: string) => (await db.query<{ n: number }>(`select count(*)::int n from ${t}`)).rows[0].n
  expect([await count('member_blocks'), await count('reports'), await count('lbe_private.blocked_words')]).toEqual([1, 1, 1])
})

it('can settle a dispute that was already open', async () => {
  const [{ id }] = await asUser<{ id: string }>(db, admin, `select id from disputes where status = 'open'`)
  expect(await call(db, admin, `admin_settle_dispute($1, 'cancelled')`, [id])).toBe('ok')
  expect((await db.query('select exchange_status from conversations where id = $1', [confirmed])).rows).toEqual([{ exchange_status: 'cancelled' }])
  expect(await credits(db, buyer)).toBe(5)
})
