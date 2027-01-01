# Account Deletion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a member permanently delete their own account, with fair treatment of everyone they traded with and real erasure of their personal details.

**Architecture:** One `service_role`-only Postgres function, `delete_account`, does all database work in a single transaction: settles exchanges, scrubs data, leaves an empty `profiles` row, and deletes the `auth.users` row. Shared server code checks the password, calls that function, then removes photos; a website action and an iPhone endpoint both use it. The website shows "Deleted user" wherever `profiles.deleted_at` is set.

**Tech Stack:** Next.js 14 App Router, TypeScript, Supabase (Postgres, RLS, Auth, Storage), Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-31-account-deletion-design.md`

## Global Constraints

- Project root: `C:\Users\seanb\Desktop\Little Book Exchange`. Work on branch `account-deletion`. The user merges the PR themselves.
- SQL is only **appended** to `supabase/schema.sql`, in two blocks headed `-- ── Migration: account deletion 1/2 — one welcome credit per phone ──` and `-- ── Migration: account deletion 2/2 — delete_account ──`, each followed by `-- Run this block in Supabase SQL Editor:`. To change an existing function or policy, redefine it in the new block. Never edit earlier blocks.
- SQL must be safe to re-run: `create or replace`, `drop … if exists`, `add column if not exists`, `on conflict do nothing`.
- Functions are `security definer set search_path = public, pg_temp`. Expected outcomes are returned as statuses, not raised.
- Internal functions: `revoke execute … from public, anon, authenticated`. Supabase grants execute by default, so omitting the grant isn't enough.
- Demo mode keeps working: every demo branch stays, and `/profile/delete` renders sample numbers with an inert button.
- Phone numbers never appear in a message, response or log sent to another person. Passwords are never logged.
- Exact display name: `Deleted user`. Exact closed-thread text: `This member deleted their account.`
- New UI uses the folk-editorial look (`.home-v2` tokens in `app/home.css`).
- Database test files start with `// @vitest-environment node`.
- Don't start a second `next dev` in this folder. Reuse http://localhost:3007.
- Commit after every task, with the message ending `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

**Full test run** (used below as "the full run"): the suite takes over a minute as one command, so run these three at the same time and require all to pass:

```bash
npx vitest run supabase --maxWorkers=33%
npx vitest run app --maxWorkers=33%
npx vitest run lib components --maxWorkers=33%
```

## Review Focus

1. **Double tap or retry on "Delete my account"**: the second call returns `ok`, and credits, notifications and ledger rows aren't duplicated → Task 3.
2. **Leaver is a seller in one exchange and a buyer in another at the same time**: each settles by its own rule → Task 3.
3. **Bundle books**: completing moves the whole `book_count`, not 1 → Task 3.
4. **A buyer requests the book just as the seller deletes**: `request_book` returns `not_available`, with no stuck hold → Task 4.
5. **Message threads about a removed book**: still open with title and cover, and "Back to book" reaches a friendly page rather than a 404 → Tasks 6 and 7.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/schema.sql` | Two appended blocks (Tasks 1–4) |
| `supabase/tests/bonusPhone.test.ts` (new) | One credit per phone number |
| `supabase/tests/accountDeletion.test.ts` (new) | `delete_account` and the summary |
| `supabase/tests/deletedMember.test.ts` (new) | What a deleted member, and others, can no longer do |
| `lib/account/deleteAccount.ts` (new) | Server-only: password check → database → photos |
| `lib/account/purgePhotos.ts` (new) | Server-only: empty a member's photo folder |
| `app/api/account/delete/route.ts` (new) | iPhone app endpoint |
| `lib/displayName.ts` (new) | "Deleted user" naming |
| `app/profile/delete/` (new) | `page.tsx`, `DeleteAccountForm.tsx`, `actions.ts`, `delete.css` |
| Modified | cron route, dashboard files, listing pages, seller reviews page, homepage, admin tabs, `lib/types.ts` |

---

### Task 1: One welcome credit per phone number

**Files:**
- Modify: `supabase/schema.sql` (append block 1/2)
- Test: `supabase/tests/bonusPhone.test.ts`

**Interfaces:**
- Produces:
  - table `bonus_claimed_phones(phone_hash text primary key, claimed_at timestamptz not null default now())`
  - `lbe_phone_hash(p_phone text) → text`, internal; null when there is no usable number
  - `my_bonus_phone_used() → boolean`, granted to `authenticated`

- [ ] **Step 1: Set up.** Create branch `account-deletion` and commit the spec and this plan. Run `npm install`: `@electric-sql/pglite` is in `package.json` but missing from `node_modules`, which currently makes all 7 database test files fail to load. Then `npx vitest run supabase --maxWorkers=33%`. Expected: all pass. Don't continue until they do.

- [ ] **Step 2: Write the failing tests.** Helper `verify(db, id, phone)` updates `auth.users` with `phone`, `phone_confirmed_at = now()` and `email_confirmed_at = now()`. Post books with `seedListing`.

```ts
it('awards once per number, whatever its format', async () => {
  const a = await createUser(db); await verify(db, a, '13125550100'); await post3(a)
  expect(await credits(db, a)).toBe(1)
  const b = await createUser(db); await verify(db, b, '+1 (312) 555-0100'); await post3(b)
  expect(await credits(db, b)).toBe(0)
  expect(await call(db, b, 'my_bonus_phone_used()')).toBe(true)
  expect(await call(db, a, 'my_bonus_phone_used()')).toBe(false) // they claimed it themselves
})
it('leaves a verified number eligible when the credit was never earned', …)
  // a verifies 3125550101 and posts nothing; b verifies it and posts 3 → b has 1 credit
it('keeps the earning number used after the member changes numbers', …)
  // a earns on 3125550102, verifies 3125550103; b verifies 3125550102 and posts 3 → 0 credits
it('awards when a member with 3 books switches from a used number to an unused one', …)
  // 0 credits before the switch, 1 after, with no further book posted
it('hides the table and the key from members', …)
  // asUser select on bonus_claimed_phones and private_keys rejects with /permission denied/
  // calling lbe_phone_hash as a member rejects with /permission denied/
it('never blocks phone verification when recording fails', …)
  // delete the key row from private_keys; verify() still succeeds, 0 credits; restore the key
```

- [ ] **Step 3: Run** `npx vitest run supabase/tests/bonusPhone.test.ts`. Expected: FAIL, `my_bonus_phone_used` does not exist.

- [ ] **Step 4: Append the SQL.**
  - `private_keys(name text primary key, value bytea not null)`, seeded once with a `'bonus_phone'` key from `decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex')`.
  - Both new tables: enable RLS with no policies, and `revoke all … from anon, authenticated`.
  - `lbe_phone_hash`: strip non-digits; prefix `1` if 10 digits remain; return null if empty. Use the built-in `sha256`, which avoids depending on where Supabase installs `pgcrypto`:

```sql
encode(sha256(v_key || sha256(v_key || convert_to(v_digits, 'UTF8'))), 'hex')
```

  - Redefine `maybe_award_onboarding_bonus(uuid)`: lock the profile row `for update`, keep the existing three conditions, then hash `auth.users.phone`. If null, return. `insert into bonus_claimed_phones … on conflict do nothing`; if nothing was inserted, return without awarding. Otherwise award exactly as today. Wrap the body in a block whose `exception when others` raises a warning, so a failure undoes both the record and the credit but never the caller's work.
  - Redefine `sync_verification_status()` to also call `maybe_award_onboarding_bonus(new.id)` after its update. This covers switching numbers, where `phone_verified` stays true and the existing trigger doesn't fire.
  - `my_bonus_phone_used()`: true only when the caller's phone is verified, `onboarding_bonus_claimed` is false, and the number is recorded.
  - Backfill: insert hashes for every profile with `onboarding_bonus_claimed` and a non-null `auth.users.phone`.

- [ ] **Step 5: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.

- [ ] **Step 6: Commit** `feat: one welcome credit per phone number`.

---

### Task 2: Deletion columns, statuses and summary

**Files:**
- Modify: `supabase/schema.sql` (start block 2/2)
- Test: `supabase/tests/accountDeletion.test.ts`

**Interfaces:**
- Produces:
  - `profiles.deleted_at` (publicly readable), `profiles.photos_purged_at` (private)
  - statuses: conversations `'cancelled'`, listings `'removed'`, ledger reason `'account_deleted'`
  - `lbe_ends_completed(p_conv conversations, p_leaver uuid) → boolean`, internal
  - `account_deletion_summary() → jsonb`, granted to `authenticated`:
    `{ blocker: null | 'open_dispute' | 'admin', dispute_title: string | null, credits, cancelling, completing, books }`

- [ ] **Step 1: Write the failing tests.**

```ts
it.each([
  // leaver, buyerMarked, sellerMarked, completes
  ['buyer', false, false, false], ['buyer', true, false, true], ['buyer', false, true, true], ['buyer', true, true, true],
  ['seller', false, false, false], ['seller', true, false, true], ['seller', false, true, false], ['seller', true, true, true],
])('%s leaves, buyer marked %s, seller marked %s → completes %s', …)
  // confirmed exchange with timestamps set directly; summary shows completing 1/0 and cancelling 0/1
it('counts a requested exchange as cancelling', …)
it('counts books coming down', …)
  // seller with active, paused, pending (requested), sold-but-cancelling and completed-sold listings → books: 4
it('reports an open dispute with the book title, whoever filed it', …)
it('reports admin for an admin account', …)
it('lets everyone read deleted_at but not photos_purged_at', …)
```

- [ ] **Step 2: Run** the file. Expected: FAIL, `account_deletion_summary` does not exist.

- [ ] **Step 3: Append the SQL.**
  - Drop constraint `profiles_id_fkey`. Comment above it: deleting a user from the Supabase dashboard now leaves their profile behind, so use `select delete_account('<user id>')` in the SQL Editor instead.
  - Add both columns, and `grant select (deleted_at) on profiles to anon, authenticated`.
  - Re-create `conversations_exchange_status_check`, `listings_status_check` and `credit_transactions_reason_check` with their current values plus the new one.
  - `lbe_ends_completed`: `exchange_status = 'confirmed'` and (`buyer_picked_up_at` is set, or the leaver is the buyer and `seller_picked_up_at` is set).
  - `account_deletion_summary`: `books` counts the caller's `active`, `paused` and `pending` listings, plus `sold` ones whose exchange will cancel, minus any whose exchange will complete.

- [ ] **Step 4: Run** the file. Expected: PASS.

- [ ] **Step 5: Commit** `feat: account deletion summary`.

---

### Task 3: `delete_account`

**Files:**
- Modify: `supabase/schema.sql` (continue block 2/2)
- Test: `supabase/tests/accountDeletion.test.ts`

**Interfaces:**
- Consumes: `lbe_ends_completed` (Task 2)
- Produces: `delete_account(p_user_id uuid) → text`: `'ok' | 'open_dispute' | 'admin' | 'not_found'`, granted to `service_role` only

- [ ] **Step 1: Write the failing tests.** Call it with `db.query('select delete_account($1)', [id])`.

```ts
it('settles each exchange by the handover table', …)
  // the same 8 rows as Task 2, with a 2-book bundle; completes → buyer −2, seller +2, listing 'sold', completion_type 'manual'
  // cancels → status 'cancelled', completed_at set, no credits move
it('settles a selling and a buying exchange in the same deletion', …)
it('buyer leaves before pickup: listing returns to active, including from sold', …)
it('seller leaves: buyer can spend the held credits again', …)
  // buyer with 1 credit then request_book on another listing → status 'ok'
it('notifies the other member even with purchase notifications off', …)
  // exact titles and bodies below
it('keeps typed messages word for word and scrubs automatic ones', …)
  // chat body containing "call 312-555-0100" unchanged; confirmation body equals the exact text below;
  // pickup body contains "Deleted user" and not the username; the other member's own messages unchanged
it('clears pickup details only where the leaver was the seller', …)
it('deletes listings without threads and marks the rest removed', …)
  // the thread, title, author and cover_url survive; description, pickup_description, photo_url(_2,_3) null; city ''
  // another member's saved_listings row for a removed book is gone
it('keeps completed history, and reviews both ways', …)
it('leaves no trace of personal details', …)
  // unique username/email/phone/address; scan every text/jsonb column of every public table, excluding
  // messages of kind 'chat' and disputes.message → zero matches; auth.users row gone
it('records lost credits in the ledger and zeroes the balance', …)
it('closes support threads', …) // repliable = false, messages kept
it('blocks on an open dispute and for an admin, changing nothing', …)
it('is safe to call twice', …) // second → 'ok'; notification and ledger counts unchanged
it('changes nothing if it fails partway', …)
  // add a temporary BEFORE DELETE trigger on auth.users that raises; call rejects; profile, listing and exchange unchanged
it('lets the same email and username sign up again', …)
it('cannot be called by members', …) // asUser rejects with /permission denied/
```

- [ ] **Step 2: Run** the file. Expected: the new tests FAIL.

- [ ] **Step 3: Implement** in this order, which matters:
  1. If the profile already has `deleted_at`, return `'ok'`; if it doesn't exist, `'not_found'`.
  2. Lock the member's listings, then the exchanges they're in, then their profile, `for update`. Return `'admin'` or `'open_dispute'` if blocked.
  3. Delete **other** members' `purchase_decision` and `pickup` notifications for exchanges with the leaver. The old bodies contain the address.
  4. Complete or cancel each `requested`/`confirmed` exchange. Completing updates only the conversation, and the existing trigger moves the credits. Where the leaver was the buyer and it cancels, set the listing to `active`.
  5. Insert one notification per settled exchange, ignoring preferences, with `entity_id` set to the conversation. Use type `purchase_decision` for cancelled and `pickup` for completed, so the Exchanges badge already works.
  6. Rewrite the leaver's `confirmation` and `pickup` messages; clear `confirmed_address`, `confirmed_address_unit` and `confirmed_pickup` where they were the seller.
  7. Listings, as in spec step 5. Only `sold` (not cancelled) and `given` keep their status.
  8. Delete their `tbr_entries`, `saved_listings`, `notifications` and `email_log` rows; set `repliable = false` on their support threads.
  9. Under `set_config('app.bypass_credit_guard', 'true', true)`: write the ledger row if credits are above 0, then empty the profile as in spec step 9.
  10. Delete from `auth.users`.

  Exact copy:

| Case | Title | Body |
|---|---|---|
| To buyer, cancelled | `Exchange cancelled` | `The seller of {title} deleted their account. Your credits are available again.` |
| To seller, cancelled | `Exchange cancelled` | `The buyer of {title} deleted their account. Your book is available again.` |
| Completed | `Exchange completed` | `{title} was marked picked up, and the other member has since deleted their account.` |
| Confirmation message | | `📍 Exchange confirmed. Pickup details were removed because this member deleted their account.` |

- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: delete_account database function`.

---

### Task 4: A deleted member is powerless

**Files:**
- Modify: `supabase/schema.sql` (finish block 2/2)
- Test: `supabase/tests/deletedMember.test.ts`

**Interfaces:**
- Produces: trigger function `refuse_deleted_member()`; redefined `start_conversation`, `admin_update_user_credits`, `admin_list_users`, and the chat-message and photo-upload policies

- [ ] **Step 1: Write the failing tests.** After `delete_account`, call `asUser` with the deleted id, imitating a token that hasn't expired.

```ts
it.each(['create_listing', 'start_conversation', 'chat message insert', 'tbr_entries insert', 'saved_listings insert',
  'reviews insert', 'library_locations insert', 'profiles update', 'book-photos upload'])('refuses a deleted member: %s', …)
  // each rejects or changes zero rows; re-query as superuser to prove nothing was written
it('refuses a chat message to a deleted member, but the thread stays readable', …)
it('start_conversation about a removed or deleted seller’s book returns not_found', …)
it('request_book on a removed book returns not_available and holds no credits', …)
it('admin_update_user_credits refuses a deleted profile; admin_list_users omits it', …)
it('the other member can still hide the old exchange', …)
it('ordinary members are unaffected', …) // chat, post and profile edit still work
```

- [ ] **Step 2: Run** the file. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `refuse_deleted_member()` raises `'This account has been deleted.'` when `auth.uid()` belongs to a profile with `deleted_at` set. Attach as `before insert or update` on `profiles, listings, conversations, messages, saved_listings, tbr_entries, library_locations, location_reports, reviews, disputes`. `delete_account` passes because `service_role` calls have no `auth.uid()`.
  - Recreate `"Participants can send chat messages"` with an added check that neither participant has `deleted_at` set, and `"Users can upload photos to their own folder"` with the same check on the caller.
  - Redefine the three functions, changing only what the tests require. `admin_update_user_credits` raises `'User not found.'` for a deleted profile, matching its existing style.

- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.

- [ ] **Step 5: Commit** `feat: lock out deleted members`.

---

### Task 5: Server code, endpoint and photo cleanup

**Files:**
- Create: `lib/account/deleteAccount.ts`, `lib/account/purgePhotos.ts`, `app/api/account/delete/route.ts`
- Modify: `app/api/cron/resolve-pickups/route.ts`
- Test: one `.test.ts` beside each

**Interfaces:**
- Consumes: `delete_account` (Task 3); `createServiceRoleClient()`, `userFromBearer(request)` (existing)
- Produces:
  - `type DeleteResult = 'ok' | 'wrong_password' | 'open_dispute' | 'admin' | 'error'`
  - `deleteAccount(user: { id: string; email?: string | null }, password: string): Promise<DeleteResult>`
  - `purgeMemberPhotos(userId: string): Promise<boolean>`

- [ ] **Step 1: Write the failing tests.**

```ts
// deleteAccount
it('returns wrong_password and never calls delete_account')
it('calls delete_account with the verified user id, then purges photos')
it('returns ok when the photo purge fails')
it('retries once on deadlock (code 40P01), then returns error')
it('passes through open_dispute and admin without purging photos')
// purgeMemberPhotos
it('removes every page of files from <user id>/ and sets photos_purged_at')  // 1000 then 3 then 0 files
it('sets photos_purged_at for an empty folder')
it('returns false and leaves photos_purged_at empty when removal fails')      // must not loop forever
// route
it('401 without a valid token'); it('400 without a password')
it('ignores a user id in the body')                                          // deletes the token's user
it.each([['ok',200],['wrong_password',403],['open_dispute',409],['admin',409],['error',500]])('%s → %i')
// cron
it('retries photo cleanup for deleted members with photos_purged_at empty')
it('still resolves pickups when photo cleanup throws')
```

- [ ] **Step 2: Run** `npx vitest run lib/account app/api`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Password check: `signInWithPassword` on a throwaway anon client (`persistSession: false`), as in `app/api/auth/username-signin/route.ts`. Never use the member's own client or the service-role client for it.
  - Photos: bucket `book-photos`, `list(userId, { limit: 1000 })` then `remove`, repeated until the list is empty.
  - Route responses: `{ status: DeleteResult }`.
  - Cron: after pickups, select profiles with `deleted_at` set and `photos_purged_at` null, limit 20. Add `photosPurged` to the JSON.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat: account deletion endpoint and photo cleanup`.

---

### Task 6: "Deleted user" across the dashboard

**Files:**
- Create: `lib/displayName.ts`, `lib/displayName.test.ts`
- Modify: `app/profile/page.tsx`, `DashboardClient.tsx`, `HistorySection.tsx`, `MessagesTab.tsx`, `dashboard.css` and their tests (all in `app/profile/`); `lib/types.ts`

**Interfaces:**
- Produces: `displayName(p: { username?: string | null; name?: string | null; deleted_at?: string | null } | null | undefined, fallback: string): string`, returning `'Deleted user'` when `deleted_at` is set, otherwise `name || username || fallback`

- [ ] **Step 1: Write the failing tests.**

```ts
// displayName: deleted beats a name; name, then username, then fallback; null profile → fallback
// MessagesTab, other member deleted:
it('shows Deleted user, a neutral avatar without initials, and no rating link')
it('replaces the message box with "This member deleted their account."')
it('still shows the book title and Back to book for a removed listing')
// HistorySection:
it('shows "Cancelled: the other member deleted their account" for a cancelled exchange')
it('offers no Rate Seller button for a cancelled exchange or a deleted seller')
// DashboardClient:
it('does not list a cancelled exchange under Sold or Bought')
// Wallet:
it('replaces the checklist with "This phone number has already earned the welcome credit." when bonusPhoneUsed')
it('shows no Wallet badge when bonusPhoneUsed')
```

- [ ] **Step 2: Run** `npx vitest run app/profile lib/displayName.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - `page.tsx`: add `deleted_at` to the profiles lookup. Call `my_bonus_phone_used` and pass `bonusPhoneUsed: boolean` to `DashboardClient` (false in demo mode).
  - Keep the phone verification control available when `bonusPhoneUsed`, so the member can switch to another number.
  - `lib/types.ts`: add `'removed'` to `ListingStatus`. `DashboardClient`: add `'cancelled'` to the exchange status type.

- [ ] **Step 4: Run** the same command. Expected: PASS.

- [ ] **Step 5: Commit** `feat: show deleted members in the dashboard`.

---

### Task 7: "Deleted user" on public and admin pages

**Files:**
- Modify: `app/listings/page.tsx`, `app/listings/[id]/page.tsx`, `app/sellers/[id]/reviews/page.tsx`, `app/page.tsx`, `app/layout.tsx`, `app/admin/AdminClient.tsx`, `app/admin/AdminInboxTab.tsx`, `app/admin/LocationsAdminTab.tsx`, `lib/actions/emailAdmin.ts` (only if its query shows a name)
- Test: beside each page that has no suitable test file yet

**Interfaces:**
- Consumes: `displayName` (Task 6)

- [ ] **Step 1: Write the failing tests.**

```ts
it('listing page shows "This book is no longer available." for a removed book, with a link to Browse')  // no photos, seller, heart or request button
it('sold listing by a deleted member says Listed by Deleted user, with no rating link')
it('seller reviews page is not found for a deleted seller')
it('a deleted reviewer is shown as Deleted user')
it('homepage counts exclude removed listings and deleted members')
it('admin inbox and disputes show Deleted user')
```

- [ ] **Step 2: Run** the new test files. Expected: FAIL.

- [ ] **Step 3: Implement.** Every query that loads `username` for display also loads `deleted_at` and uses `displayName`, keeping that screen's current fallback. Homepage: `.neq('status', 'removed')` on the "Books Posted" count and `.is('deleted_at', null)` on the readers count. Admin activity names come from `admin_list_users`, which omits deleted members, so look up the missing ids from `profiles`.

- [ ] **Step 4: Check nothing was missed.** Run `grep -rnE "select\([^)]*username" app lib components --include=*.ts --include=*.tsx`. Every result used for display must include `deleted_at`.

- [ ] **Step 5: Run** the full run. Expected: PASS.

- [ ] **Step 6: Commit** `feat: show deleted members on public and admin pages`.

---

### Task 8: The delete page

**Files:**
- Create: `app/profile/delete/page.tsx`, `DeleteAccountForm.tsx`, `actions.ts`, `delete.css`, with tests
- Modify: `app/profile/DashboardClient.tsx` (link at the bottom of the Profile tab), `app/page.tsx` (confirmation banner)

**Interfaces:**
- Consumes: `account_deletion_summary` (Task 2), `deleteAccount` (Task 5), `startSupportConversationAndRedirect` (existing, `app/profile/actions.ts`)
- Produces:
  - `type DeletionSummary = { blocker: null | 'open_dispute' | 'admin'; dispute_title: string | null; credits: number; cancelling: number; completing: number; books: number }`
  - `deleteMyAccount(formData: FormData): Promise<{ error: string }>`, which redirects to `/?account_deleted=1` on success

- [ ] **Step 1: Write the failing tests.**

```ts
it('shows each line with real numbers')
  // credits 4, cancelling 2, completing 1, books 3 → the spec's exact sentences
it('uses singular wording for 1'); it('leaves out lines that are zero')
it('dispute version names the book and offers Message support, with no password field')
it('admin version says "Admin accounts can\'t be deleted here."')
it('shows "That password isn\'t right." and keeps the page')
it('shows "Something went wrong and your account was not deleted. Please try again." on error')
it('disables the button while submitting')
it('on success clears the sb-* cookies and redirects to /?account_deleted=1')
it('demo mode shows sample numbers and the button does nothing')
it('homepage shows "Your account has been deleted." with ?account_deleted=1')
it('Profile tab has a Delete account link to /profile/delete')
```

- [ ] **Step 2: Run** `npx vitest run app/profile app/page.test.tsx`. Expected: FAIL.

- [ ] **Step 3: Implement.** Copy comes from the spec's "What the member sees". After `ok`, call `signOut({ scope: 'local' })`, ignore any error because the user no longer exists, and explicitly delete cookies starting `sb-`. If the summary fails to load, show the "Something went wrong" message instead of the form. Call `redirect` outside any `try`.

- [ ] **Step 4: Run** the full run. Expected: PASS.

- [ ] **Step 5: Look at it** on http://localhost:3007: `/profile?tab=account`, `/profile/delete` and `/?account_deleted=1`, at phone and desktop widths. On a phone, the buttons must clear the 64px bottom bar. Show the user screenshots.

- [ ] **Step 6: Commit** `feat: delete account page`.

---

### Task 9: Release

**Files:**
- Create: `C:\Users\seanb\Desktop\LBE rollout\4 - account deletion.sql` (both blocks, copied exactly from `schema.sql`)

- [ ] **Step 1: Verify.** At the same time, run the full run and `npx tsc --noEmit`. Expected: all clean. Run `npm run build` only in a separate worktree, because it shares `.next` with the running dev server.

- [ ] **Step 2: Open a PR** once the user says to push.

- [ ] **Step 3: Ask the user to run the SQL file** in the Supabase SQL Editor, **before** merging, since the new site reads `deleted_at`. Running it first is safe for the current site.

- [ ] **Step 4: Ask the user to merge**, and wait for the Vercel deployment.

- [ ] **Step 5: Live check with throwaway accounts.** Two new members, A and B. A uploads a listing photo; B requests the book; A confirms; A deletes their account. Confirm:
  - A can't sign in, and A's row is gone from Supabase → Authentication → Users
  - A's photo folder in `book-photos` is empty
  - B sees the cancellation notice, credits available again, and the thread under "Deleted user" without A's address
  - A's email can sign up again

- [ ] **Step 6: If the database isn't allowed to delete the sign-in record**, nothing will have changed, because the transaction rolls back. Stop and report. The fallback in the spec is to remove that step from `delete_account`, call `auth.admin.deleteUser` straight afterwards in `deleteAccount.ts`, and have the daily cron retry failures.

## Added after the final review

- Live check, with two throwaway accounts: also finish one exchange before deleting, and confirm the other member still has its History, messages and ledger rows.
- Look in `auth.audit_log_entries` for the deleted member's email. If Supabase keeps it there, delete those rows or say so in the privacy policy.
