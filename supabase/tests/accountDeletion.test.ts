// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, seedConversation, asUser, call, credits } from './harness'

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

const del = async (id: string) => (await db.query<{ r: string }>('select delete_account($1) as r', [id])).rows[0].r
const one = async <T = Record<string, any>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]
const many = async <T = Record<string, any>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows
const notices = (id: string) => many('select type, title, body, entity_id from notifications where user_id = $1 order by title', [id])
const say = (convo: string, sender: string, body: string, kind = 'chat') =>
  db.query('insert into messages (conversation_id, sender_id, body, kind) values ($1, $2, $3, $4)', [convo, sender, body, kind])

describe('delete_account: exchanges', () => {
  it.each(HANDOVER)('%s leaves, buyer marked %s, seller marked %s → completes %s', async (leaver, buyerMarked, sellerMarked, completes) => {
    const ex = await exchange({ buyerMarked, sellerMarked, bundleBooks: 1, title: 'Emma' })
    const stayer = leaver === 'buyer' ? ex.seller : ex.buyer
    expect(await del(ex[leaver])).toBe('ok')
    const c = await one('select exchange_status, completed_at, completion_type from conversations where id = $1', [ex.convo])
    expect(c.completed_at).not.toBeNull()
    const listing = await one('select status from listings where id = $1', [ex.listing])
    if (completes) {
      expect(c).toMatchObject({ exchange_status: 'completed', completion_type: 'manual' })
      expect(listing.status).toBe('sold')
      expect(await credits(db, stayer)).toBe(leaver === 'buyer' ? 2 : 3)
      expect(await notices(stayer)).toEqual([{ type: 'pickup', title: 'Exchange completed', entity_id: ex.convo,
        body: 'Emma was marked picked up, and the other member has since deleted their account.' }])
    } else {
      expect(c).toMatchObject({ exchange_status: 'cancelled', completion_type: null })
      expect(listing.status).toBe(leaver === 'buyer' ? 'active' : 'removed')
      expect(await credits(db, stayer)).toBe(leaver === 'buyer' ? 0 : 5)
      expect(await notices(stayer)).toEqual([{ type: 'purchase_decision', title: 'Exchange cancelled', entity_id: ex.convo,
        body: leaver === 'buyer'
          ? 'The buyer of Emma deleted their account. Your book is available again.'
          : 'The seller of Emma deleted their account. Your credits are available again.' }])
    }
  })

  it('settles a selling and a buying exchange in the same deletion', async () => {
    const me = await createUser(db, { credits: 1 })
    const selling = await exchange({ seller: me, sellerMarked: true })
    const buying = await exchange({ buyer: me, sellerMarked: true })
    expect(await del(me)).toBe('ok')
    expect((await one('select exchange_status s from conversations where id = $1', [selling.convo])).s).toBe('cancelled')
    expect((await one('select exchange_status s from conversations where id = $1', [buying.convo])).s).toBe('completed')
    expect(await credits(db, selling.buyer)).toBe(5)
    expect(await credits(db, buying.seller)).toBe(1)
  })

  it('a requested book goes back up when the buyer leaves', async () => {
    const { buyer, listing } = await exchange({ status: 'requested' })
    await del(buyer)
    expect((await one('select status from listings where id = $1', [listing])).status).toBe('active')
  })

  it('frees the buyer’s held credits when the seller leaves', async () => {
    const { seller, buyer } = await exchange({ buyerCredits: 1 })
    const other = await seedListing(db, await createUser(db))
    expect(await call(db, buyer, 'request_book($1)', [other])).toEqual({ status: 'insufficient_credits' })
    await del(seller)
    expect(await call(db, buyer, 'request_book($1)', [other])).toMatchObject({ status: 'ok' })
  })

  it('notifies the other member even with notifications turned off', async () => {
    const a = await exchange()
    const b = await exchange({ buyerMarked: true })
    await db.query('update profiles set notify_purchase_decision = false, notify_pickup = false where id = any($1)', [[a.buyer, b.seller]])
    await del(a.seller)
    await del(b.buyer)
    expect(await notices(a.buyer)).toHaveLength(1)
    expect(await notices(b.seller)).toHaveLength(1)
  })
})

describe('delete_account: what stays and what goes', () => {
  it('keeps typed messages word for word and rewrites automatic ones', async () => {
    const { seller, buyer, convo } = await exchange({ status: 'completed' })
    await say(convo, seller, 'call 312-555-0100')
    await say(convo, seller, '📍 Exchange confirmed! Here\'s how to connect:\n👤 oldname\n🏠 12 Elm St', 'confirmation')
    await say(convo, seller, '📦 oldname marked this picked up! Please confirm on your end within 48 hours.', 'pickup')
    await say(convo, buyer, '📦 buyername marked this picked up! Please confirm on your end within 48 hours.', 'pickup')
    await del(seller)
    const bodies = (await many<{ body: string }>('select body from messages where conversation_id = $1', [convo])).map(m => m.body)
    expect(bodies.sort()).toEqual([
      'call 312-555-0100',
      '📍 Exchange confirmed. Pickup details were removed because this member deleted their account.',
      '📦 Deleted user marked this picked up! Please confirm on your end within 48 hours.',
      '📦 buyername marked this picked up! Please confirm on your end within 48 hours.',
    ].sort())
  })

  it('clears pickup details only where the leaver was the seller', async () => {
    const me = await createUser(db, { credits: 5 })
    const sold = await exchange({ seller: me, status: 'completed' })
    const bought = await exchange({ buyer: me, status: 'completed' })
    await db.query(`update conversations set confirmed_address = '1 A St', confirmed_address_unit = '2', confirmed_pickup = 'porch' where id = any($1)`, [[sold.convo, bought.convo]])
    await del(me)
    const q = 'select confirmed_address a, confirmed_address_unit u, confirmed_pickup p from conversations where id = $1'
    expect(await one(q, [sold.convo])).toEqual({ a: null, u: null, p: null })
    expect(await one(q, [bought.convo])).toEqual({ a: '1 A St', u: '2', p: 'porch' })
  })

  it('deletes books nobody wrote about and marks the rest removed', async () => {
    const seller = await createUser(db)
    const fan = await createUser(db)
    const alone = await seedListing(db, seller)
    const { listing: talked, convo } = await exchange({ seller, buyer: fan, status: 'none', title: 'Emma', bundleBooks: 1 })
    const { listing: sold } = await exchange({ seller, buyer: fan, status: 'completed' })
    await db.query(`update listings set description = 'd', pickup_description = 'p', city = 'Springfield', photo_url = 'x', photo_url_2 = 'y', photo_url_3 = 'z', cover_url = 'c' where user_id = $1`, [seller])
    await db.query('insert into saved_listings (user_id, listing_id) values ($1, $2), ($1, $3)', [fan, talked, sold])
    await del(seller)
    expect(await many('select id from listings where id = $1', [alone])).toHaveLength(0)
    const q = 'select status, title, author, cover_url, description, pickup_description, city, photo_url, photo_url_2, photo_url_3, book_count from listings where id = $1'
    const scrubbed = { author: 'Frank Herbert', cover_url: 'c', description: null, pickup_description: null, city: '', photo_url: null, photo_url_2: null, photo_url_3: null }
    expect(await one(q, [talked])).toEqual({ status: 'removed', title: 'Emma', book_count: 2, ...scrubbed })
    expect(await one(q, [sold])).toEqual({ status: 'sold', title: 'Dune', book_count: 1, ...scrubbed })
    expect(await many('select id from conversations where id = $1', [convo])).toHaveLength(1)
    expect(await many('select listing_id from saved_listings where user_id = $1', [fan])).toEqual([{ listing_id: sold }])
  })

  it('keeps reviews both ways', async () => {
    const me = await createUser(db)
    const a = await exchange({ seller: me, status: 'completed' })
    const b = await exchange({ buyer: me, status: 'completed' })
    await db.query('insert into reviews (conversation_id, seller_id, reviewer_id, rating) values ($1, $2, $3, 5), ($4, $5, $6, 4)',
      [a.convo, a.seller, a.buyer, b.convo, b.seller, b.buyer])
    await del(me)
    expect(await many('select id from reviews where $1 in (seller_id, reviewer_id)', [me])).toHaveLength(2)
  })

  it('leaves no trace of personal details', async () => {
    const secret = { username: 'Zebrafish77', email: 'zebra@secret.test', phone: '9998887777', address: '77 Zebra Lane', unit: 'Apt Zq', spot: 'zebra porch' }
    const me = await createUser(db, { username: secret.username, email: secret.email, credits: 0 })
    await db.query(`update profiles set phone = $2, address = $3, address_unit = $4, pickup_description = $5, zip = '77777' where id = $1`, [me, secret.phone, secret.address, secret.unit, secret.spot])
    const buyer = await createUser(db, { credits: 2 })
    const listing = await seedListing(db, me)
    const { id } = await call<{ id: string }>(db, buyer, 'request_book($1)', [listing])
    await call(db, me, 'confirm_exchange($1, $2::jsonb)', [id, JSON.stringify({ pickup_mode: 'anytime', city: 'Springfield', address: secret.address, address_unit: secret.unit, pickup: secret.spot })])
    await call(db, me, 'mark_picked_up($1)', [id])
    await db.query(`insert into email_log (kind, recipient_user_id, recipient_email, subject, status) values ('broadcast', $1, 'old@secret.test', 's', 'sent'), ('broadcast', null, $2, 's', 'sent')`, [me, secret.email])
    await db.query(`insert into tbr_entries (user_id, title, author, city, state) values ($1, 'T', 'A', '', '')`, [me])

    const cols = await many<{ t: string; c: string }>(
      `select c.table_name t, c.column_name c from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
       where c.table_schema = 'public' and t.table_type = 'BASE TABLE' and (c.data_type in ('text', 'jsonb') or c.udt_name = 'citext')`)
    const needles = [...Object.values(secret), 'old@secret.test']
    const hits = async () => {
      const found: string[] = []
      for (const { t, c } of cols) {
        const skip = t === 'messages' ? `and kind <> 'chat'` : ''
        const { n } = await one<{ n: number }>(`select count(*)::int n from "${t}" x where exists (select 1 from unnest($1::text[]) s where x."${c}"::text ilike '%' || s || '%') ${skip}`, [needles])
        if (n > 0) found.push(`${t}.${c}`)
      }
      return found
    }
    // The scan must be able to see the details in the first place.
    expect(await hits()).toEqual(expect.arrayContaining(['profiles.username', 'profiles.email', 'messages.body', 'notifications.body', 'conversations.confirmed_address', 'email_log.recipient_email']))
    expect(await del(me)).toBe('ok')
    expect(await hits()).toEqual([])
    expect(await many('select id from auth.users where id = $1', [me])).toHaveLength(0)
    expect(await many('select id from tbr_entries where user_id = $1', [me])).toHaveLength(0)
    const p = await one('select username, email, city, state, zip, credits, email_verified, phone_verified, marketing_opt_out, notify_message, deleted_at from profiles where id = $1', [me])
    expect(p.deleted_at).not.toBeNull()
    expect(p).toMatchObject({ username: null, email: null, city: '', state: '', zip: '', credits: 0, email_verified: false, phone_verified: false, marketing_opt_out: true, notify_message: false })
  })

  it('records lost credits in the ledger and zeroes the balance', async () => {
    const me = await createUser(db, { credits: 4 })
    await del(me)
    expect(await credits(db, me)).toBe(0)
    expect(await many('select amount, reason from credit_transactions where user_id = $1', [me])).toEqual([{ amount: -4, reason: 'account_deleted' }])
  })

  it('keeps support threads but closes them', async () => {
    const me = await createUser(db)
    const { id } = await call<{ id: string }>(db, me, 'start_support_conversation()')
    await say(id, me, 'help')
    await del(me)
    expect((await one('select repliable from conversations where id = $1', [id])).repliable).toBe(false)
    expect(await many('select id from messages where conversation_id = $1', [id])).toHaveLength(1)
  })
})

describe('delete_account: safety', () => {
  const snapshot = (ids: string[]) => many('select id, username::text, email, credits, deleted_at from profiles where id = any($1) order by id', [ids])

  it('blocks on an open dispute and for an admin, changing nothing', async () => {
    const { seller, buyer, convo } = await exchange()
    await db.query(`insert into disputes (conversation_id, reporter_id, message) values ($1, $2, 'x')`, [convo, buyer])
    const admin = await createUser(db, { isAdmin: true })
    const before = await snapshot([seller, buyer, admin])
    expect(await del(seller)).toBe('open_dispute')
    expect(await del(buyer)).toBe('open_dispute')
    expect(await del(admin)).toBe('admin')
    expect(await snapshot([seller, buyer, admin])).toEqual(before)
    expect((await one('select exchange_status s from conversations where id = $1', [convo])).s).toBe('confirmed')
  })

  it('is safe to call twice, and reports an unknown id', async () => {
    const { seller, buyer } = await exchange({ buyerMarked: true })
    expect(await del(seller)).toBe('ok')
    const ledger = await many('select id from credit_transactions where user_id = any($1)', [[seller, buyer]])
    expect(await del(seller)).toBe('ok')
    expect(await notices(buyer)).toHaveLength(1)
    expect(await many('select id from credit_transactions where user_id = any($1)', [[seller, buyer]])).toHaveLength(ledger.length)
    expect(await del('00000000-0000-0000-0000-000000000000')).toBe('not_found')
  })

  it('changes nothing if it fails partway', async () => {
    const { seller, buyer, convo, listing } = await exchange()
    const before = await snapshot([seller, buyer])
    await db.exec(`create function boom() returns trigger as $$ begin raise exception 'boom'; end; $$ language plpgsql;
      create trigger boom before delete on auth.users for each row execute procedure boom();`)
    try {
      await expect(del(seller)).rejects.toThrow('boom')
    } finally {
      await db.exec('drop trigger boom on auth.users; drop function boom();')
    }
    expect(await snapshot([seller, buyer])).toEqual(before)
    expect((await one('select exchange_status s from conversations where id = $1', [convo])).s).toBe('confirmed')
    expect((await one('select status from listings where id = $1', [listing])).status).toBe('sold')
    expect(await notices(buyer)).toHaveLength(0)
  })

  it('lets the same email and username sign up again', async () => {
    const me = await createUser(db, { username: 'comeback', email: 'comeback@example.com' })
    await del(me)
    const again = await createUser(db, { username: 'comeback', email: 'comeback@example.com' })
    expect((await one('select username::text u from profiles where id = $1', [again])).u).toBe('comeback')
  })

  it('cannot be called by members', async () => {
    const me = await createUser(db)
    await expect(call(db, me, 'delete_account($1)', [me])).rejects.toThrow(/permission denied/)
    await expect(call(db, null, 'delete_account($1)', [me])).rejects.toThrow(/permission denied/)
  })
})
