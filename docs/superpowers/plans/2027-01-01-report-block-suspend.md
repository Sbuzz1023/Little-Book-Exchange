# Report, Block, Suspend and Settling Disputes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members can report and block; the admin can suspend members and decides who gets the credits in every dispute.

**Architecture:** All rules live in Postgres: a read rule hides listings, triggers refuse suspended members and offensive words, and `security definer` functions do each action in one transaction. The website adds thin server actions, two dialogs and a Reports admin tab on top, so the iPhone app can reuse the same functions.

**Tech Stack:** Next.js 14 App Router, TypeScript, Supabase (Postgres, RLS, Storage), Vitest, PGlite.

**Spec:** `docs/superpowers/specs/2027-01-01-report-block-suspend-design.md`

## Global Constraints

- Project root: `C:\Users\seanb\Desktop\Little Book Exchange`, branch `report-and-block`. Merging, pushing and running SQL on the live project happen only with Sean's go-ahead.
- SQL is only **appended** to `supabase/schema.sql`, in one block headed `-- ── Migration: report, block, suspend ──` then `-- Run this block in Supabase SQL Editor:`. Each task appends to the end of that block. Never edit earlier blocks; redefine functions and policies instead, starting from their **latest** definition in the file.
- SQL must be safe to re-run: `create or replace`, `drop … if exists`, `add column if not exists`, `on conflict do nothing`.
- Public functions are `security definer set search_path = public, pg_temp` and return expected outcomes as statuses. Member functions: `grant execute … to authenticated`, `revoke … from public, anon`. Admin functions also check `is_admin` and return `'not_allowed'` (or no rows).
- Helpers that could reveal a block or suspension live in schema `lbe_private`, which the API doesn't expose. Never put them in `public`.
- Nothing shown to a member may say or imply that they were blocked, that the other person is suspended, or who reported them.
- Exact copy: `You blocked this member.` · `You can't message this member.` · `Your account is suspended. Message support if you have questions.` · `Please remove offensive language and try again.` · `Thanks. We'll take a look. They won't be told who reported them.`
- Word list entries never appear in the repo. Tests use the made-up word `zorkle`.
- Member screens use the folk-editorial look (`.home-v2` tokens); admin screens match the existing admin look. A filled pill is a button; plain text is a label.
- Demo mode keeps working: new screens render, and their buttons do nothing.
- Database test files start with `// @vitest-environment node` and use `supabase/tests/harness.ts`.
- Don't start a second `next dev` in this folder. Reuse http://localhost:3007 if it is running.
- Commit after every task, with the message ending `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

**Full run** (run these three at the same time; all must pass):

```bash
npx vitest run supabase --maxWorkers=33%
npx vitest run app --maxWorkers=33%
npx vitest run lib components --maxWorkers=33%
```

## Review Focus

1. **The same buyer requests a book again after the admin cancelled their confirmed exchange.** The chat row is reused, so old pickup marks would complete the new exchange at once. It must start clean → Task 3.
2. **Double tap on Block, Complete, Cancel or Suspend.** The second call changes nothing: no second dispute, credit move or notification → Tasks 3, 4, 5.
3. **Bundles.** Completing or cancelling a dispute moves or releases the whole `book_count`, not 1 → Task 4.
4. **A buyer's credits are held by a confirmed exchange with someone they blocked.** That book is now hidden, but the "not enough credits" note must still count it → Task 8.
5. **A message that fails to send** (blocked mid-conversation, offensive word, no signal) keeps the typed text and shows why → Task 8.

## Spec details settled here

- A missing `cancel_reason` means `account_deleted`, so `delete_account` and old rows need no change.
- The suspension reason goes in a `suspensions` table, not on `profiles`, because `get_my_profile` returns every profile column to the member.
- A dispute opened by a suspension counts in the member's total but not as a "different person" for the Repeat flag.
- The word filter skips support chats, so members can quote what was said to them.

## File Structure

| File | Responsibility |
|---|---|
| `supabase/schema.sql` | One appended block (Tasks 1–6) |
| `supabase/tests/blocking.test.ts`, `settling.test.ts`, `suspending.test.ts`, `reports.test.ts`, `wordFilter.test.ts` (new) | Database rules |
| `lib/actions/safety.ts` (new) | Member actions: report, block, unblock |
| `lib/actions/adminSafety.ts` (new) | Admin actions: settle, suspend, close reports, take down |
| `lib/reports/notifyAdmins.ts`, `app/api/reports/notify/route.ts` (new) | Report emails |
| `components/MemberActions.tsx`, `ReportDialog.tsx`, `BlockDialog.tsx`, `safety.css` (new) | "Report · Block" links and dialogs |
| `app/profile/BlockedMembers.tsx` (new) | List with Unblock |
| `components/SuspendedBanner.tsx` (new) | Banner |
| `app/admin/ReportsAdminTab.tsx`, `ReportRow.tsx` (new) | Reports tab |
| Modified | dashboard, messages, history, listing, reviews and sign-up pages, layout, admin Users and Disputes, `lib/cancelledMessage.ts`, `lib/pickupStatus.ts`, `lib/disputeEnrichment.ts` |

---

### Task 1: Hiding listings

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/blocking.test.ts`.

**Interfaces — Produces:**
- `member_blocks(blocker_id uuid, blocked_id uuid, created_at timestamptz, primary key (blocker_id, blocked_id), check (blocker_id <> blocked_id))`, both referencing `profiles`. RLS: select where `blocker_id = auth.uid()` or admin. No write policies.
- `profiles.suspended_at timestamptz`, not granted to members.
- `lbe_private.is_admin() → boolean`, `.is_suspended(p_user uuid) → boolean`, `.pair_blocked(p_a uuid, p_b uuid) → boolean` (either direction), `.hidden_owner_ids() → setof uuid` (suspended members, plus both directions of the caller's blocks). All `stable security definer`. Schema usage and execute granted to `anon, authenticated`.
- `my_exchange_books() → table(id uuid, title text, author text, photo_url text, cover_url text, city text, pickup_description text, status text, book_count integer, visible boolean)`: books in exchanges where the caller is buyer or seller. `visible` follows the read rule below.

- [ ] **Step 1: Write failing tests.** Insert block rows and set `suspended_at` directly with `db.query` (the functions come later).

```ts
it.each(['blocker', 'blocked'])('hides listings both ways: seen by the %s', …)
  // asUser select id from listings where user_id = other → []
it('hides bundle books along with their listing', …)            // listing_books → []
it('still shows them to strangers and signed-out visitors', …)  // asUser(db, null, …) → 1 row
it('hides a suspended member’s listings from everyone but them and admins', …)
it('my_exchange_books still returns a hidden book, with visible = false', …)
it('my_exchange_books returns nothing for a stranger', …)
it('leaves exactly one select policy on listings and on listing_books', …) // pg_policies
it('members can read only blocks they made', …)
it('members cannot read suspended_at', …)                       // rejects /permission denied/
```

- [ ] **Step 2: Run** `npx vitest run supabase/tests/blocking.test.ts`. Expected: FAIL, `member_blocks` does not exist.

- [ ] **Step 3: Append the SQL.** The live database may have older policy names, and policies combine with OR, so one leftover would undo the hiding. Drop them by command rather than name:

```sql
do $$
declare p record;
begin
  for p in select policyname, tablename from pg_policies
           where schemaname = 'public' and tablename in ('listings', 'listing_books') and cmd = 'SELECT'
  loop execute format('drop policy %I on public.%I', p.policyname, p.tablename); end loop;
end $$;
create policy "Listings are viewable unless hidden" on listings for select using (
  user_id = (select auth.uid())
  or (select lbe_private.is_admin())
  or user_id not in (select lbe_private.hidden_owner_ids())
);
create policy "Listing books follow their listing" on listing_books for select using (
  exists (select 1 from listings l where l.id = listing_id)
);
```

- [ ] **Step 4: Run** the new file, then `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: hide listings between blocked members`.

---

### Task 2: Refusing messages, requests and suspended members

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/blocking.test.ts`, `supabase/tests/suspending.test.ts`.

**Interfaces**
- Consumes: Task 1 helpers.
- Produces:
  - `lbe_private.chat_open(p_conversation_id uuid) → boolean`: false if either side is deleted or suspended, or the pair is blocked.
  - `lbe_private.lock_pair(p_a uuid, p_b uuid) → void`: transaction advisory lock on the unordered pair.
  - `my_closed_threads() → table(conversation_id uuid, reason text)`: `you_blocked` if the caller blocked the other, otherwise `unavailable` if the chat is closed by a block or suspension. Deleted members are left out, since the site already handles them.
  - Trigger function `refuse_suspended_member()`, raising `Your account is suspended.`

- [ ] **Step 1: Write failing tests.**

```ts
// blocking.test.ts, each run from both sides
it('refuses chat, start_conversation and request_book', …)
  // chat rejects /row-level security/; start_conversation → {status:'not_found'}; request_book → {status:'not_available'}
it('leaves support chats working', …)
it('sends no To Be Read alert between blocked members, and still alerts others', …)
it('my_closed_threads says you_blocked to the blocker and unavailable to the other', …)
it('says unavailable, not suspended, when the other member is suspended', …)
// suspending.test.ts
it.each(attempts)('refuses a suspended member: %s', …)
  // the attempts table from deletedMember.test.ts, minus start_support_conversation and create_notification,
  // plus mark_picked_up, hide_exchange, set_listing_status
it('lets them read, open and use support chat, mark notifications read, and mark credits seen', …)
it('lets delete_account run', …)
it('refuses others who message or request from them', …)
it('leaves them out of home_top_readers and To Be Read alerts', …)
```

- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Append the SQL.**
  - Redefine `start_conversation`, `request_book`, `notify_tbr_matches`, `move_saved_to_tbr` and `home_top_readers` with these checks. `move_saved_to_tbr` returns `'not_found'` for a hidden book.
  - `request_book` and `start_conversation`: read the owner, call `lock_pair`, and only then lock the listing and check. Check the buyer's own suspension after their profile row is locked.
  - Policy `"Participants can send chat messages"` on `messages`: same as today, with the deleted check replaced by `lbe_private.chat_open(conversation_id)`.
  - Trigger `refuse_suspended_member_trigger` on every table that has `refuse_deleted_member_trigger`, **except** `notifications`. It lets through `conversations` rows with `type = 'admin'`, `messages` in such a conversation, and `profiles` updates where only `credits_seen_at` changed.
  - Storage policy `"Users can upload photos to their own folder"`: add `not lbe_private.is_suspended(auth.uid())`.
- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: refuse blocked and suspended members`.

---

### Task 3: Block, unblock, and keeping evidence

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/blocking.test.ts`, `exchangeRequests.test.ts`, `listings.test.ts`.

**Interfaces — Produces:**
- `conversations.cancel_reason text check (in ('account_deleted','member','buyer','admin'))`, `conversations.pickup_clock_at timestamptz`.
- `disputes`: `source text not null default 'member' check (in ('member','block','suspend'))`, `outcome text check (in ('completed','cancelled','dismissed','closed'))`, `counts boolean not null default true`, `settled_by uuid`, `against_id uuid`; `reporter_id` nullable.
- `block_preview(p_member uuid) → jsonb` `{requested: int, confirmed: int}`.
- `block_member(p_member uuid) → jsonb` `{status: 'ok' | 'not_allowed' | 'not_found', dispute_ids: uuid[]}`.
- `unblock_member(p_member uuid) → text` `'ok'`.
- `my_disputed_exchanges() → table(conversation_id uuid, is_open boolean, settled boolean)`. `settled` is true when the latest dispute's outcome is `completed` or `cancelled`.
- `lbe_private.end_exchange(p_conversation_id uuid, p_reason text, p_listing_status text, p_notify uuid[]) → void`: sets `cancelled`, `completed_at`, `cancel_reason` and the listing's status, and adds a `purchase_decision` notification titled `Exchange cancelled` for each listed member. Not executable by members.

Notification text, also used in Task 7: buyer `This exchange was cancelled. Your credits are available again.`, seller `This exchange was cancelled. Your book is available again.`

- [ ] **Step 1: Write failing tests.**

```ts
it('cancels a requested exchange, releases the hold and relists the book', …)        // buyer blocks; seller blocks
  // status 'cancelled', cancel_reason 'member', listing 'active', only the other member notified, body has no 'block'
it('sends the blocked member no To Be Read alert when the book is relisted', …)
it('turns a confirmed exchange into one open block dispute and holds the credits', …)
  // source 'block', reporter_id = blocker, listing stays 'sold', credits unchanged, dispute_ids has 1 id
it('keeps an existing open dispute instead of adding another', …)                    // dispute_ids []
it('leaves completed exchanges alone, and the buyer can still review', …)
it('handles several exchanges in both directions in one call', …)
it('changes nothing on a second tap', …)
it('needs both members to unblock when both blocked', …)
it('refuses blocking yourself', …)                                                   // not_allowed
it('shows the other member only that it is disputed, never who blocked', …)
  // select from disputes → []; my_disputed_exchanges → [{conversation_id, is_open: true, settled: false}]
it('removes blocks when either member deletes their account', …)
it('starts clean when the same buyer requests again after a cancelled confirmed exchange', …)
  // pickup marks, pickup_clock_at, cancel_reason, hidden flags and confirmed_* are all reset
// exchangeRequests.test.ts
it('keeps a cancelled request when anyone typed a message or a dispute exists', …)   // cancel_reason 'buyer'
// listings.test.ts
it('turns a deleted listing into removed when it has typed chat or a dispute', …)    // others' saved rows deleted
it('will not delete or edit a removed listing', …)                                   // 'not_allowed' from both
```

- [ ] **Step 2: Run the three files.** Expected: FAIL.
- [ ] **Step 3: Append the SQL.**
  - `block_member` order: `lock_pair`, lock the pair's conversations by id, insert the block, then settle exchanges. The block must exist before the book is relisted, or the alert goes out. Dispute message: `Opened automatically because one member blocked the other.`
  - Redefine `request_book` (from Task 2's version) so its `on conflict` branch resets the fields listed in the test.
  - Redefine `cancel_request`, `delete_listing` and `update_listing`. Typed chat means `messages.kind = 'chat'`.
  - Drop every `SELECT` policy on `disputes` with the Task 1 loop, then create one allowing the reporter or an admin.
  - Delete a member's blocks with a trigger on `profiles` when `deleted_at` becomes set.
- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: block and unblock members`.

---

### Task 4: Settling disputes

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/settling.test.ts`, `lockdown.test.ts`.

**Interfaces**
- Consumes: `lbe_private.end_exchange`, Task 3 columns.
- Produces:
  - `admin_settle_dispute(p_dispute_id uuid, p_outcome text) → text`. Outcomes: `completed`, `cancelled`, `dismissed`, `closed`. Returns `ok`, `not_allowed`, `not_found`, `already_settled`, `wrong_status`, `cannot_continue`.
  - `admin_set_dispute_counts(p_dispute_id uuid, p_counts boolean) → text`, for settled disputes only.

- [ ] **Step 1: Write failing tests.** Cover pickup marks `none`, `buyer`, `seller`, `both`, each at 1 hour and 72 hours old.

```ts
it.each(MARKS)('completed pays the seller whatever the marks (%s)', …)     // also a bundle with book_count 3
it.each(MARKS)('cancelled moves no credits and pauses the book (%s)', …)   // cancel_reason 'admin', listing 'paused'
it('dismissed with one old mark stays confirmed and waits a fresh 48 hours', …)
  // resolve_pickup → 'waiting'; with pickup_clock_at 49 hours ago → 'completed_auto_timeout'
it('dismissed with no marks carries on; with both marks it completes', …)
it('refuses dismissed on an open dispute if the pair is blocked or either is suspended', …) // cannot_continue
it('allows only closed or dismissed when the exchange is not confirmed', …) // others → wrong_status
it('does nothing the second time', …)                                       // already_settled, credits moved once
it('notifies both members even with notifications off', …)
it('the daily job cannot complete an exchange with an open dispute', …)
it('dismissed sets counts to false; admin_set_dispute_counts turns it back on', …)
it('refuses members', …)
```

  In `lockdown.test.ts`, replace "an admin can resolve a dispute directly" with: an admin can update `admin_read_at`, but updating `status` or deleting is refused.

- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Append the SQL.**
  - Settling sets `status = 'resolved'`, `outcome`, `resolved_at`, `settled_by`. Complete sets `exchange_status = 'completed'`, `completed_at`, `completion_type = 'manual'`, and the existing trigger moves the credits. Notification type is `pickup`, title `Exchange settled`, body `Our team reviewed this exchange and marked it complete.` Cancel uses `end_exchange` with status `paused`, and bodies matching Task 7's `admin` text.
  - Dismissing with exactly one mark sets `pickup_clock_at = now()`, then always calls `resolve_pickup(id, null)`.
  - Redefine `resolve_pickup` to measure 48 hours from `coalesce(pickup_clock_at, buyer_picked_up_at, seller_picked_up_at)`.
  - `revoke update, delete on disputes from authenticated, anon; grant update (admin_read_at) on disputes to authenticated;` and drop the policy `"Admins can delete disputes"`.
- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: admin decides who gets the credits in a dispute`.

---

### Task 5: Suspending and member records

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/suspending.test.ts`.

**Interfaces — Produces:**
- `suspensions(id uuid, user_id uuid, reason text not null, suspended_by uuid, created_at timestamptz, lifted_at timestamptz)`, readable by admins only.
- `admin_set_suspended(p_user uuid, p_suspended boolean, p_reason text default null) → text`: `ok`, `not_allowed`, `not_found`, `is_admin`, `reason_required`.
- `admin_list_users` also returns `suspended_at timestamptz` as its last column. Use `drop function if exists` first, because the return type changes, and grant again.

- [ ] **Step 1: Write failing tests.**

```ts
it('cancels requested exchanges as buyer and as seller, and notifies the other member', …)
it('opens a suspend dispute for each confirmed exchange without one', …)
  // source 'suspend', reporter_id null, against_id = member, credits still held
it('hides listings, and lifting brings them back with the same status', …)
it('keeps cancelled exchanges and disputes as they are after lifting', …)
it('changes nothing when suspended twice', …)
it('refuses admins as targets, members as callers, and an empty reason', …)
it('never returns the reason to the member', …)   // get_my_profile has suspended_at, no reason; suspensions → []
it('a suspended member with an open dispute cannot delete; after settling they can', …)
```

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Append the SQL.** Order: lock the member's listings, then conversations, then profile; set `suspended_at`; **then** query the exchanges, so a request that was in flight is caught. Dispute message: `Opened automatically because a member was suspended.`
- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: suspend members`.

---

### Task 6: Reports, records and the word filter

**Files:** Modify `supabase/schema.sql`. Test `supabase/tests/reports.test.ts`, `supabase/tests/wordFilter.test.ts`.

**Interfaces — Produces:**
- `reports(id, reporter_id, reported_id, kind, target_id, reason, note, snapshot jsonb, status default 'open', created_at, closed_at, closed_by, admin_read_at, admin_notified_at)`. Kinds: `chat`, `listing`, `review`, `member`. Statuses: `open`, `actioned`, `dismissed`. Admins can select, and update only `admin_read_at`.
- `file_report(p_kind text, p_target_id uuid, p_reason text, p_note text) → jsonb` `{status, id}`. Statuses: `ok`, `not_allowed`, `not_found`, `invalid_reason`, `note_required`, `already_open`, `too_many`. Reasons: `harassment`, `offensive`, `scam`, `no_show`, `other`.
- Snapshots: chat `{messages: [{sender: 'reporter' | 'reported', body, at}]}`; listing `{title, author, description, bundle_name, photos: text[]}`; review `{rating, text}`; member `{}`.
- `admin_close_report(p_report_id uuid, p_status text) → text`.
- `admin_take_down_listing(p_listing_id uuid) → text`: `ok`, `not_allowed`, `not_found`, `confirmed_exchange`.
- `admin_member_records() → table(user_id uuid, disputes_filed int, disputes_against int, reports_filed int, reports_against int, blocked_by int, is_repeat boolean)`.
- `username_allowed(p_username text) → boolean`, also granted to `anon`.
- `lbe_private.blocked_words(word text primary key)`, created empty.

- [ ] **Step 1: Write failing tests.**

```ts
// reports.test.ts
it('copies the last 50 typed messages and never the automatic ones', …)   // address and username absent from snapshot
it('copies a listing and a review from the database', …)
it('refuses strangers to a chat, support chats, yourself, and a bad reason', …)
it('needs a note for other', …)
it('allows one open report per thing, and 20 per day', …)
it('survives the listing, the review and both accounts being deleted', …)
it('is invisible to members, including the reporter', …)
it('takes a listing down, cancels its request and messages the owner in support', …)
  // listing 'removed'; message: Your listing "Dune" was taken down because it broke our rules. Reply here if you have questions.
it('will not take down a listing with a confirmed exchange', …)
it('flags repeat at 2 different people for disputes, 2 for reports, or 3 blocks', …)
  // two disputes from one person → false; dismissed ones and source 'suspend' don't count as people
// wordFilter.test.ts: insert 'zorkle' into the list
it.each(places)('refuses it in %s', …)
  // listing description, bundle_name, review text, username, exchange chat, location name and description
it('ignores case, matches whole words only', …)                            // 'ZORKLE!' refused, 'zorkles' allowed
it('allows it in titles, authors and support chats', …)
it('does not stop unrelated edits to older content that contains it', …)
it('never stops an automatic message or account deletion', …)
it('username_allowed answers for signed-out visitors', …)
```

- [ ] **Step 2: Run both files.** Expected: FAIL.
- [ ] **Step 3: Append the SQL.** The filter is one trigger function that takes the column names as trigger arguments, checks only values that changed, and raises `Please remove offensive language and try again.` On `messages` it applies only when `kind = 'chat'` and the conversation is an exchange. `admin_take_down_listing` locks the conversations, then the listing, then looks for requested or confirmed exchanges again before acting.
- [ ] **Step 4: Run** `npx vitest run supabase --maxWorkers=33%`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: reports, member records and word filter`.

---

### Task 7: Server actions and shared helpers

**Files:** Create `lib/actions/safety.ts`, `lib/actions/adminSafety.ts`, `lib/reports/notifyAdmins.ts`, `app/api/reports/notify/route.ts`, each with a `.test.ts` beside it. Modify `lib/cancelledMessage.ts`, `lib/pickupStatus.ts`, `lib/disputeEnrichment.ts`, `lib/types.ts`, `lib/noDirectWrites.test.ts`.

**Interfaces**
- Consumes: the functions from Tasks 3–6.
- Produces:
  - `type Result = { ok: boolean; error?: string }`
  - `safety.ts`: `reportContent(input: { kind: ReportKind; targetId: string; reason: ReportReason; note: string }): Promise<Result>`, `getBlockPreview(memberId): Promise<{ requested: number; confirmed: number }>`, `blockMember(memberId): Promise<Result>`, `unblockMember(memberId): Promise<Result>`
  - `adminSafety.ts`: `settleDispute(id, outcome)`, `setDisputeCounts(id, counts)`, `setSuspended(userId, suspended, reason?)`, `closeReport(id, status)`, `takeDownListing(id)`, `markReportsRead(ids)`, all `Promise<Result>`
  - `notifyAdminsOfReport(reportId: string): Promise<boolean>`
  - `cancelledMessage(role: 'buyer' | 'seller', reason: CancelReason | null): string`
  - `pickupState` takes `pickupClockAt: string | null` and uses it for the deadline when set.
  - `EnrichedDispute` gains `source`, `outcome`, `counts`, `exchangeStatus`, `bookCount`, `buyerPickedUpAt`, `sellerPickedUpAt`, `buyerName`, `sellerName`, `canDismiss`. `reporterId` may be null. `buildDisputeTally` skips disputes with `counts === false`, and credits suspend disputes to `against_id`.

- [ ] **Step 1: Write failing tests.** Each action: signed out, each database status mapped to a readable message, success. `blockMember` calls `notifyAdminsOfDispute` once per returned id, and still succeeds if an email fails. `reportContent` does the same with its one id. Report emails are claimed through `admin_notified_at`, so a retry sends nothing, and never contain the reporter's name. The route returns 404 unless the caller filed the report. Exact `cancelledMessage` text:

| Reason | Buyer | Seller |
|---|---|---|
| null, `account_deleted` | unchanged | unchanged |
| `member` | This exchange was cancelled. Your credits are available again. | This exchange was cancelled. Your book is available again. |
| `buyer` | You cancelled this request. | The buyer cancelled this request. Your book is available again. |
| `admin` | Our team reviewed this exchange and cancelled it. Your credits are available again. | Our team reviewed this exchange and cancelled it. Your book is paused in your listings. Unpause it when you're ready. |

- [ ] **Step 2: Run** `npx vitest run lib app/api`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow `lib/disputes/notifyAdmins.ts` and `app/api/disputes/notify/route.ts`. The route checks who filed the report with the service role, since members can't read reports. Add `reports` and `member_blocks` to `LOCKED` in `noDirectWrites.test.ts`. In demo mode every action returns `{ ok: true }` without calling Supabase. Leave the old `adminSetDisputeStatus` and `adminDeleteDispute` until Task 10.
- [ ] **Step 4: Run** the same command, then `npx tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat: server actions for reporting, blocking and settling`.

---

### Task 8: Member screens: report, block and closed chats

**Files:** Create `components/MemberActions.tsx`, `ReportDialog.tsx`, `BlockDialog.tsx`, `safety.css`, `app/profile/BlockedMembers.tsx`, with tests. Modify `app/profile/page.tsx`, `DashboardClient.tsx`, `MessagesTab.tsx`, `HistorySection.tsx`, `app/listings/[id]/page.tsx`, `app/sellers/[id]/reviews/page.tsx`.

**Interfaces**
- Consumes: `safety.ts`, `my_exchange_books`, `my_closed_threads`, `my_disputed_exchanges`, `cancelledMessage`.
- Produces:
  - `<MemberActions kind targetId memberId memberName isDemo canBlock? disputeHref? />`: two quiet text links, "Report" and "Block".
  - Dashboard exchange rows gain `closedReason: 'you_blocked' | 'unavailable' | null`, `settledByTeam: boolean`, `bookVisible: boolean`.

- [ ] **Step 1: Write failing tests.**
  - `ReportDialog`: the five reasons use the spec's wording; "Something else" without a note is refused; ticking "Also block this member" blocks after a successful report; thank-you copy; the Dispute hint shows only with `disputeHref`; errors keep what was typed.
  - `BlockDialog` shows lines for the preview counts: `1 request between you will be cancelled.` and `1 confirmed exchange will go to our team to settle. Credits stay on hold until then.`
  - `MessagesTab`: both closed texts replace the message box; Unblock appears only for `you_blocked`; no Report or Block on support chats; "Back to book" is hidden when `bookVisible` is false; a failed send restores the text and shows the offensive-language message or `Your message wasn't sent. Please try again.`
  - `HistorySection`: text by `cancel_reason`; `Our team settled this exchange.` when completed with `settledByTeam`.
  - Listing and reviews pages: links hidden when signed out and on your own content; each review has Report.
  - Dashboard: removed listings don't appear.
- [ ] **Step 2: Run** `npx vitest run app/profile app/listings app/sellers components`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `app/profile/page.tsx`: book details come from `my_exchange_books`, disputes from `my_disputed_exchanges`, and own listings exclude `removed`. Pass `pickup_clock_at` to `pickupState`.
  - Listing page credit note: build the `OpenRequestRow[]` from the buyer's conversations joined in code to `my_exchange_books`, not the embedded `listings(...)`, which is now null for hidden books. Add a test with a hidden book holding a credit.
  - `BlockedMembers` goes in the Profile tab above "Delete account", and shows nothing when the list is empty.
- [ ] **Step 4: Run** the same command and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Look at it** in demo mode at phone and desktop widths: both dialogs, a closed chat, Blocked members.
- [ ] **Step 6: Commit** `feat: report and block from chats, listings and reviews`.

---

### Task 9: Suspended banner and word filter messages

**Files:** Create `components/SuspendedBanner.tsx` with a test. Modify `app/layout.tsx`, `app/auth/signup/page.tsx`, `app/post/actions.ts`, `app/profile/actions.ts`, `lib/actions/reviews.ts`, `lib/actions/libraryLocations.ts`.

**Interfaces — Produces:** `friendlyDbError(message: string | undefined, fallback: string): string` in `lib/friendlyDbError.ts`. It passes through the offensive-language and suspended messages and returns the fallback for anything else.

- [ ] **Step 1: Write failing tests.** The banner shows the exact copy, with "Message support" opening the support chat. `friendlyDbError` covers all three cases. Sign-up with a refused username shows the offensive-language message before creating an account. Posting, reviewing, editing a profile and adding a location each show the friendly message.
- [ ] **Step 2: Run** `npx vitest run app lib components --maxWorkers=33%`. Expected: FAIL.
- [ ] **Step 3: Implement.** The layout reads `suspended_at` from its existing `get_my_profile` call. Posting, reviewing and location forms keep what was typed. Sign-up calls `username_allowed` first.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat: suspended banner and word filter messages`.

---

### Task 10: Admin screens

**Files:** Create `app/admin/ReportsAdminTab.tsx`, `ReportRow.tsx`, with tests. Modify `AdminClient.tsx`, `DisputeRow.tsx`, `DisputesAdminTab.tsx`, `lib/actions/admin.ts`, `lib/adminUnread.ts`, and their tests.

**Interfaces — Consumes:** `adminSafety.ts`, `admin_member_records`, `EnrichedDispute`.

- [ ] **Step 1: Write failing tests.**
  - `DisputeRow`: Complete, Cancel and Dismiss on a confirmed exchange. Each confirmation names both people and the credits, such as `Pay Maya 3 credits from Sam?` Dismiss is missing when `canDismiss` is false. Only Close and Dismiss show when the exchange isn't confirmed. Settled rows show the outcome and a "Doesn't count" switch, and old ones keep Resolved or Unresolved. Labels `Blocked during exchange` and `Member suspended`. Who marked pickup is shown. No Delete.
  - `ReportsAdminTab`: Active and History, unread badge, saved copy for each kind, and only the actions that apply to it. Suspend asks for a reason. Deleted members show as "Deleted user" with no message button.
  - Users tab: status comes from `suspended_at` and survives a reload; Suspend asks for a reason; Lift works; Repeat flag; the card lists disputes, reports and `Blocked by 3`.
- [ ] **Step 2: Run** `npx vitest run app/admin`. Expected: FAIL.
- [ ] **Step 3: Implement.** Load listing `book_count` and pickup marks with disputes, and `member_blocks` to work out `canDismiss`. Remove `adminSetDisputeStatus`, `adminDeleteDispute`, `toggleStatus` and the local-only Status dropdown. The mobile tab bar now has 7 tabs, so let it scroll sideways.
- [ ] **Step 4: Run** the **Full run**, `npx tsc --noEmit`, `npx next lint`. Expected: all pass. Run `npx next build` only if no dev server is using `.next`.
- [ ] **Step 5: Commit** `feat: reports tab, settling disputes and suspending in admin`.

---

### Task 11: Release preparation

**Files:** Create in `C:\Users\seanb\Desktop\LBE rollout`: `5 - report block suspend.sql` (the exact migration block), `6 - report block suspend check.sql`, `7 - word list.sql`. Test `supabase/tests/reportBlockMigration.test.ts`.

- [ ] **Step 1: Write the migration test.** Load `schema.sql`, run the block a second time on a database holding a dispute of each old status, a cancelled exchange and a listing. It must succeed and leave those rows unchanged. Run `npx vitest run supabase/tests/reportBlockMigration.test.ts`. Expected: PASS; fix the block if not.
- [ ] **Step 2: Write the check file.** One row per check with `OK` or `PROBLEM`: one select policy each on `listings`, `listing_books` and `disputes`; suspended trigger on every intended table; members can't execute admin-only helpers; `lbe_private` isn't in the API's exposed schemas (Sean checks this in Supabase → Settings → API).
- [ ] **Step 3: Draft the word list** in `7 - word list.sql`, outside the repo. Sean reviews it before it runs.
- [ ] **Step 4: Final review** of the whole branch against the spec, then the **Full run**.
- [ ] **Step 5: Go live, with Sean's go-ahead at each step:** push and open the PR; run file 5; merge at once; run files 6 and 7. Between file 5 and the deploy, the old site keeps working, except that old dispute buttons do nothing and members don't see disputes the other person filed.
- [ ] **Step 6: Live check** with two throwaway accounts: block mid-exchange, settle one as Complete and one as Cancel, report each kind, suspend and lift, try a listed word. Confirm with the public key that `member_blocks`, `reports` and `suspensions` return nothing. Remove the accounts with `select delete_account('<id>');`.
