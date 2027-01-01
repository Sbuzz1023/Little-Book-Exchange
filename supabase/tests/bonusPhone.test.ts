// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { createTestDb, createUser, seedListing, asUser, call, credits } from './harness'

let db: PGlite
beforeAll(async () => { db = await createTestDb() }, 60_000)

const verify = (id: string, phone: string) =>
  db.query('update auth.users set phone = $2, phone_confirmed_at = now(), email_confirmed_at = now() where id = $1', [id, phone])
async function post3(id: string) { for (let i = 0; i < 3; i++) await seedListing(db, id) }

describe('one welcome credit per phone number', () => {
  it('awards once per number, whatever its format', async () => {
    const a = await createUser(db)
    await verify(a, '13125550100')
    await post3(a)
    expect(await credits(db, a)).toBe(1)
    const b = await createUser(db)
    await verify(b, '+1 (312) 555-0100')
    expect(await call(db, b, 'my_bonus_phone_used()')).toBe(true) // known before posting any books
    await post3(b)
    expect(await credits(db, b)).toBe(0)
    const c = await createUser(db)
    await verify(c, '3125550100')
    await post3(c)
    expect(await credits(db, c)).toBe(0)
    expect(await call(db, a, 'my_bonus_phone_used()')).toBe(false)
  })

  it('leaves a verified number eligible when the credit was never earned', async () => {
    const a = await createUser(db)
    await verify(a, '13125550101')
    const b = await createUser(db)
    await verify(b, '13125550101')
    expect(await call(db, b, 'my_bonus_phone_used()')).toBe(false)
    await post3(b)
    expect(await credits(db, b)).toBe(1)
  })

  it('keeps the earning number used after the member changes numbers', async () => {
    const a = await createUser(db)
    await verify(a, '13125550102')
    await post3(a)
    await verify(a, '13125550103')
    expect(await credits(db, a)).toBe(1)
    const b = await createUser(db)
    await verify(b, '13125550102')
    await post3(b)
    expect(await credits(db, b)).toBe(0)
  })

  it('awards when a member with 3 books switches from a used number to an unused one', async () => {
    const a = await createUser(db)
    await verify(a, '13125550104')
    await post3(a)
    const b = await createUser(db)
    await verify(b, '13125550104')
    await post3(b)
    expect(await credits(db, b)).toBe(0)
    await verify(b, '13125550105')
    expect(await credits(db, b)).toBe(1)
  })

  it('hides the table, the key and the hash function from members', async () => {
    const a = await createUser(db)
    for (const sql of ['select * from bonus_claimed_phones', 'select * from private_keys', `select lbe_phone_hash('13125550100')`]) {
      await expect(asUser(db, a, sql)).rejects.toThrow(/permission denied/)
      await expect(asUser(db, null, sql)).rejects.toThrow(/permission denied/)
    }
  })

  it('never blocks phone verification when recording fails', async () => {
    await db.exec('alter table bonus_claimed_phones rename to bonus_claimed_phones_off')
    try {
      const a = await createUser(db)
      await post3(a)
      await verify(a, '13125550106')
      expect(await credits(db, a)).toBe(0)
      const { rows } = await db.query<{ phone_verified: boolean }>('select phone_verified from profiles where id = $1', [a])
      expect(rows[0].phone_verified).toBe(true)
    } finally {
      await db.exec('alter table bonus_claimed_phones_off rename to bonus_claimed_phones')
    }
  })

  it('withholds the credit when the key is missing, rather than awarding it unrecorded', async () => {
    const { rows } = await db.query<{ value: Uint8Array }>(`delete from private_keys where name = 'bonus_phone' returning value`)
    try {
      const a = await createUser(db)
      await verify(a, '13125550107')
      await post3(a)
      expect(await credits(db, a)).toBe(0)
    } finally {
      await db.query(`insert into private_keys (name, value) values ('bonus_phone', $1)`, [rows[0].value])
    }
  })
})
