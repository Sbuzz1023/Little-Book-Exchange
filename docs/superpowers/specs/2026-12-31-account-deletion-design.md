# Account Deletion (iPhone App — Project 2 of 6, part 1)

**Date:** 2026-12-31
**Status:** Approved 2026-12-31

Project 2 (App Store requirements) is split into separate pieces: **account deletion (this spec)**, then report/block, then privacy policy and terms.

## Intent

Apple requires an app with accounts to let people delete them from inside the app. Members trade with each other, so the real design problem is the people left behind: nobody should lose credits, a pickup, or their own history because someone else left.

**Goals**

1. A member can permanently delete their own account from the website, and later from the iPhone app, using the same rules.
2. Everyone they dealt with is treated fairly and told what happened.
3. The leaver's personal details are really erased, not just hidden.

**Anti-goals** (failure even if the button works)

- Another member loses credits, messages or History.
- Someone keeps a book without paying for it by deleting their account.
- A half-deleted account: signed out but still listed, or erased but still able to sign in.

**Not included:** temporary deactivation, an undo or grace period, downloading your data, refunding credits, emailing the other member, an admin "delete this user" button, report/block, and the privacy policy page itself.

## Decisions

"Sean" means stated directly. "Agreed" means proposed in conversation and accepted. "My call" means decided while writing this and not yet discussed.

| Topic | Decision | Source |
|---|---|---|
| Seller leaves with an unfinished exchange | Exchange cancelled, buyer gets credits back and a notification | Sean |
| Finished exchanges and messages | Stay for the other member, name shown as "Deleted user" | Sean |
| Buyer leaves with an unfinished exchange | Exchange cancelled, seller notified, book goes back up | Agreed |
| Unsold books | Gone from Browse and from saved lists immediately | Agreed |
| Old threads | Readable, closed to new messages | Agreed |
| Reviews they wrote | Stay, by "Deleted user"; the seller's rating is unchanged | Agreed |
| Their own seller page | Gone | Agreed |
| Personal details, To Be Read list | Erased | Agreed |
| Messages they typed | Kept word for word; the privacy policy must say so | Agreed |
| Leftover credits | Lost; the exact number is shown before confirming | Agreed |
| Timing | Immediate, no undo | Agreed |
| Open dispute | Deletion blocked until an admin settles it; points to support | Agreed |
| Book already handed over | Exchange completes instead of cancelling (below) | **My call** |
| Automatic pickup messages | Address and name removed (below) | **My call** |
| Confirming deletion | Member re-enters their password | **My call** |
| Uploaded book photos | All deleted, including on sold books | **My call** |
| Support threads and dispute records | Kept for admins as "Deleted user" | **My call** |
| Little Free Libraries and other map locations they added | Stay on the map | **My call** |
| Admin accounts | Cannot be deleted this way; admin access must be removed first | **My call** |
| Free welcome credit | Once per phone number, even after deletion; a number that never earned it stays eligible | Sean |
| Username | Released, so someone else can use it | **My call** |

### Book already handed over

Either side can press "picked up", and the exchange then waits up to 48 hours for the other. Simply cancelling in that window would let a buyer collect a book, delete their account, and leave the seller with no book and no credit. So for a `confirmed` exchange:

| Who leaves | Who has marked pickup | Result |
|---|---|---|
| Buyer | either or both | **Complete**: seller is paid |
| Seller | buyer, or both | **Complete**: the buyer has said they have the book |
| Seller | seller only | **Cancel**: the buyer never confirmed, so they keep their credits |
| Either | nobody | **Cancel** |

`requested` exchanges are always cancelled.

### Automatic pickup messages

When a seller confirms, the system posts a message containing their username and street address, and a copy goes into the buyer's notifications. The leaver didn't type these, and keeping them would contradict erasing the address. Therefore:

- `confirmation` messages sent by the leaver become: "📍 Exchange confirmed. Pickup details were removed because this member deleted their account."
- `pickup` messages sent by the leaver have the username replaced with "Deleted user".
- Saved pickup details on the exchange (`confirmed_address`, `confirmed_address_unit`, `confirmed_pickup`) are cleared **only where the leaver was the seller**, since they are the seller's details.
- Other members' `purchase_decision` and `pickup` notifications for exchanges with the leaver are deleted before the new cancellation notices are added.

Messages with `kind = 'chat'` are never changed.

## What the member sees

**Dashboard → Profile tab**, at the bottom, below everything else: a quiet "Delete account" text link. It matches the folk-editorial style and isn't a big red button.

It opens `/profile/delete`, a page with:

1. Heading: "Delete your account".
2. What will happen, using their real numbers and leaving out lines that don't apply:
   - "You'll lose your 4 credits. Credits can't be refunded."
   - "2 unfinished exchanges will be cancelled, and the other members told."
   - "1 exchange will be completed, because the book has already been picked up."
   - "3 books will be taken down."
   - "Your name, contact details and photos will be erased. Messages you've sent stay with the people you sent them to, under 'Deleted user'."
   - "This can't be undone."
3. Password field.
4. "Delete my account" (red) and "Keep my account".

**With an open dispute**, items 2–4 are replaced by: "You have an open dispute about *Book title*. We need to settle it before your account can be deleted." with a "Message support" button.

**Admins** see: "Admin accounts can't be deleted here."

**Afterwards**, they are signed out and sent to the homepage with "Your account has been deleted."

**Errors:** a wrong password shows "That password isn't right." Anything else shows "Something went wrong and your account was not deleted. Please try again." That is accurate because the database work either all happens or none of it does.

In demo mode the page renders with sample numbers and the button does nothing.

## What everyone else sees

- **Name:** "Deleted user" wherever a member's name appears: Messages, Exchanges, History, reviews, sold listings, admin. City and state are blank. The avatar is a neutral placeholder, not initials.
- **Threads:** the message box is replaced by "This member deleted their account."
- **Notifications** appear in the Exchanges tab, and are sent even if the member has purchase notifications turned off, because someone may be expecting a pickup:
  - To a buyer: "Exchange cancelled" / "The seller of *Title* deleted their account. Your credits are available again."
  - To a seller: "Exchange cancelled" / "The buyer of *Title* deleted their account. Your book is available again."
  - Where it completed: "Exchange completed" / "*Title* was marked picked up, and the other member has since deleted their account."
- **History:** cancelled exchanges appear as "Cancelled: the other member deleted their account".
- **A taken-down book's page** says "This book is no longer available." Message threads about it still show title, author and stock cover.
- **Seller page** of a deleted member: not found.

"Credits back" needs no refund step. Credits aren't deducted until an exchange completes; until then they are only held. Cancelling releases the hold.

## How it works

### Keep an empty profile row

Exchanges, messages and reviews all point at the member's `profiles` row, and deleting it would delete them too. So the row stays as an empty placeholder, while the sign-in record (`auth.users`) is truly deleted.

Database changes, as a new migration block at the end of `supabase/schema.sql`, also saved for `LBE rollout`:

- Drop the foreign key from `profiles.id` to `auth.users`, which would otherwise erase everything when the sign-in record goes.
- `profiles.deleted_at timestamptz`, readable by everyone (`grant select (deleted_at)`).
- `profiles.photos_purged_at timestamptz`, private.
- `conversations.exchange_status` also allows `'cancelled'`.
- `listings.status` also allows `'removed'`.
- `credit_transactions.reason` also allows `'account_deleted'`.

**Side effect to know about:** after this, deleting a user in the Supabase dashboard leaves their profile behind. Use `delete_account` in the SQL Editor instead. The migration comment must say so.

### Database functions

**`account_deletion_summary() → jsonb`**, for the signed-in member. Returns credits, number of exchanges that will cancel, number that will complete, number of books coming down, and any blocker (`open_dispute` with book title, or `admin`). Read-only.

**`delete_account(p_user_id uuid) → text`**, executable by `service_role` only, so a stolen browser session can't skip the password check. Returns `ok`, `open_dispute`, `admin` or `not_found`. Calling it for an already deleted member returns `ok`.

In one transaction:

1. Lock the member's listings, exchanges and profile, in the same order as the existing functions. Check for blockers: any `open` dispute on an exchange where they are buyer or seller, or `is_admin`.
2. Complete or cancel each `requested`/`confirmed` exchange using the table above. Completing sets `exchange_status = 'completed'`, `completed_at` and `completion_type = 'manual'`, so the existing trigger moves the credits. Cancelling sets `'cancelled'` and `completed_at`.
3. If the leaver was the **buyer** in a cancelled exchange, set the listing back to `active`, including from `sold`, which is its status after confirmation. The existing To Be Read alert then fires as it would for any book becoming available.
4. Clean up messages and old notifications as described, then add the new notifications.
5. Their listings:
   - Not sold or given, with no conversations: delete.
   - Not sold or given, with conversations: set to `removed`. Deleting would erase the other member's thread.
   - All that remain, including sold: clear description, pickup description, city and seller photos. Keep title, author, stock cover and bundle books.
   - Delete other members' `saved_listings` entries for listings now `removed`.
6. Delete their `tbr_entries`, `saved_listings`, `notifications`, and `email_log` rows (matched by user id or email address).
7. Set `repliable = false` on their support threads.
8. If credits remain, record a `credit_transactions` row with reason `account_deleted` for the negative amount and set credits to 0, using the existing `app.bypass_credit_guard` flag. Earlier ledger rows stay as accounting records with no personal details.
9. Empty the profile: username and email to null; phone, address, unit, city, state, zip and pickup description to blank; notification settings off; marketing opt-out on; verification flags false; `deleted_at = now()`.
10. Delete the `auth.users` row, which also ends their sessions.

Any failure rolls everything back.

### After deletion, the old sign-in must be powerless

An access token already issued can keep working for up to about an hour after the user is deleted. The database must therefore refuse a deleted member:

- Member-facing functions and direct-write policies must reject a caller whose profile has `deleted_at` set. Prefer one shared guard (for example, a trigger on the written tables) over editing every function.
- No direct update may change a deleted profile.
- `start_conversation`, `request_book` and chat messages must refuse when the **other** side is deleted or the listing is `removed`.
- `admin_update_user_credits` refuses deleted profiles. `admin_list_users` leaves them out, which also removes them from broadcasts.

### Server code

One shared function, `lib/account/deleteAccount.ts`, used by:

- the website's server action behind `/profile/delete`
- `POST /api/account/delete` for the iPhone app, with a Bearer token and `{ password }`, built like `app/api/disputes/notify`

Steps: identify the member from their session, check the password against that member's own email with a throwaway client, call `delete_account` with the service role, delete their photos, sign out.

The member id always comes from the verified session, never from the request body.

### Photos

Photos live in storage, which can't be part of the database transaction. After `delete_account` succeeds, the server deletes everything in the member's `book-photos/<user id>/` folder (listing in pages, since a folder may hold many) and sets `photos_purged_at`. If that fails, the member still sees success, and the existing daily cron route retries every profile with `deleted_at` set and `photos_purged_at` empty. Cached copies may remain reachable by direct link for a short time.

### Website changes

- A `displayName(profile)` helper returns "Deleted user" when `deleted_at` is set, and otherwise keeps each screen's current fallback ("Neighbor", "Unknown"). Queries that load names also load `deleted_at`. Places to update: `app/listings/page.tsx`, `app/listings/[id]/page.tsx`, `app/profile/page.tsx`, `DashboardClient`, `HistorySection`, `MessagesTab`, `app/sellers/[id]/reviews/page.tsx`, and the admin tabs.
- `DashboardClient` treats `cancelled` like `declined` when deciding what is still in progress; `HistorySection` includes it.
- Listing queries that don't filter by status must exclude `removed`, including the homepage "Books Posted" count.
- `lib/types.ts` gains the new statuses. Wallet needs no new transaction label, since only the leaver had the `account_deleted` row. Its checklist changes as described under "One welcome credit per phone number".

## Testing

**Database tests** (PGlite, alongside `supabase/tests`):

- every row of the handover table, checking both members' credits and the listing's status
- the other member's messages, History and reviews survive; typed messages are unchanged
- the leaver's username, email, phone and address appear nowhere in the database except inside typed chat messages and dispute text
- open disputes and admin accounts are blocked with nothing changed
- a failure partway through changes nothing
- a deleted member's leftover token can't post, message, request or edit their profile
- members can't call `delete_account` directly
- the same email and username can sign up again

**Server tests:** wrong password, missing or bad token, a user id in the body being ignored, photo failure still reporting success, and cron retry.

**Screen tests:** summary lines, the dispute and admin versions, "Deleted user" display, and closed threads.

**Live check before release**, with throwaway accounts. The local test database only imitates Supabase's sign-in and storage, so confirm on the real project that `delete_account` is allowed to remove an `auth.users` row, including for a member with uploaded photos. If it isn't, remove the sign-in record with Supabase's admin API straight after the database step and have the daily cron retry failures.

## Rollout

1. Run the migration in Supabase.
2. Deploy the website.
3. Do the live check.

The migration is safe to run first: until the new site is live, nothing calls `delete_account`.

## One welcome credit per phone number

**Rule (Sean):** once a phone number has earned the free welcome credit, it can't earn it again, even after the account is deleted. A number that was verified but never earned the credit stays eligible: a member who verified their phone, didn't finish the other tasks, and deleted their account can still earn it on a new account.

- **Recorded when the credit is awarded, not at deletion (my call).** Otherwise someone could earn the credit, change their number, then delete, and the first number would look unused.
- New private table `bonus_claimed_phones`: a scrambled phone number (primary key) and the date. No member id, and no access for members. It survives account deletion.
- The scramble is a keyed hash (HMAC) of the verified number from `auth.users.phone`, in one normalised format. A plain hash isn't enough, because every possible phone number can be tried. The key is kept in the database where members can't read it, never in the repo.
- `maybe_award_onboarding_bonus` records the number and awards the credit in the same transaction. If the number is already recorded, no credit is awarded and `onboarding_bonus_claimed` stays false. An error here must never make phone verification or posting a book fail.
- The migration records the current verified numbers of existing members who already have the credit.
- As soon as a member verifies a used number, the Wallet checklist is replaced by: "This phone number has already earned the welcome credit." They learn this before posting three books for it. A small function for the signed-in member, `my_bonus_phone_used() → boolean`, supplies the answer, only for their own verified number.
- The privacy policy must say that this scrambled number is kept after deletion.
- If a phone company reassigns a number to a new person, they won't get the credit automatically. An admin can add one by hand.

**Tests:** earn, delete, sign up again with the same number: no second credit. Verify only, delete, sign up again: credit can be earned. Earn, change number, delete, reuse the first number: no credit. Differently formatted versions of a number count as the same. Members can't read the table.

## Left to the builder

Exact folk-editorial styling of `/profile/delete`, the placeholder avatar, the form of the shared "is this member deleted" guard, and test file organisation.
