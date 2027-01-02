# Report, Block, Suspend and Settling Disputes (iPhone App, Project 2 of 6, part 2)

**Date:** 2027-01-01
**Status:** Approved 2027-01-01

Part 1 was account deletion (shipped). Verified phone sign-up is its own later piece, waiting on Twilio. Privacy policy and terms come after that. This replaces the notes in `2026-12-31-report-and-block-notes.md`, except their sign-up section.

## Intent

Members meet strangers to swap books. They need a way to get away from someone and to tell the admin about them, and the admin needs to see who keeps causing trouble and act on it. Apple also requires reporting, blocking, a filter for offensive content, and a way to reach support.

**Goals**

1. Any member can report something or block someone in a few taps, from where the problem is.
2. Blocking works everywhere, including the future iPhone app.
3. The admin decides who gets the credits in every dispute, and sees each member's record.
4. Suspending someone really stops them.

**Anti-goals** (failure even if the buttons work)

- Credits move because of a timer or a side effect after a dispute, instead of the admin's decision.
- Someone blocks to get out of paying, or to dodge a fair review.
- Evidence disappears because someone cancelled or deleted something.
- The app tells someone that they were blocked, or who reported them.

**Not included:** verified phone sign-up, flagging returning members, undoing a settled dispute, automatic suspensions, timed suspensions, appeals beyond messaging support, and changes to map location reports (they keep their own system).

## Approaches considered

- **A. The database hides listings (chosen by Sean).** Supabase never sends a hidden listing, so every screen and the iPhone app are covered. Costs: old chats and History need their own way to get a book's title and cover.
- **B. Each screen filters.** Simpler to start, but one missed screen shows a blocked person's books, and the iPhone app has to repeat it all.

Either way, rules about messaging, requesting and posting are enforced in the database. Signing out still shows everything public.

## Decisions

"Sean" means stated directly. "Agreed" means proposed in conversation and accepted. "My call" means decided while writing this, for Sean to check.

| Topic | Decision | Source |
|---|---|---|
| Members can block and unblock | Yes | Sean |
| Block during a confirmed exchange | Becomes a dispute, and the admin decides | Sean |
| Disputes stay saved under each member | Yes, and permanent Delete goes away | Sean |
| Report, block and record ideas in the notes | As described below | Agreed (overall idea) |
| Suspended members | Sign in and message support only; listings hidden; confirmed exchanges become disputes | Agreed |
| Dispute closing | Only the admin's choice moves or releases credits | Agreed |
| Reports keep their own copy of the evidence | Yes | Agreed |
| Word filter | Included, small list, details below | **My call** |
| A buyer can still review a completed exchange after a block | Yes, or a seller could block to dodge a bad review. The seller can report the review | **My call** |
| Cancelled and deleted items with evidence | Chats with typed messages or disputes are kept | **My call** |
| Book after a cancelled dispute | Goes back to the seller as paused, since they may not have it | **My call** |
| Dismissing an open dispute | Exchange carries on, with a fresh 48 hours | **My call** |
| Repeat flag | Thresholds below | **My call** |
| Suspended members can delete their account | Yes, once disputes are settled, because Apple requires deletion | **My call** |

## Reporting

**Where:** a quiet "Report" link on a chat (not the support chat), a listing, each review, and a member's reviews page. Signed-in members only. You can't report yourself.

**The form:** pick a reason (Harassment or threats, Offensive content, Scam or dishonest, Didn't show up, Something else), add an optional note, and tick "Also block this member" if wanted. The note is required for "Something else".

**Afterwards:** "Thanks. We'll take a look. They won't be told who reported them." If the problem is an unfinished exchange, the form also points to Dispute, because only a dispute pauses credits.

**Rules**

- One open report per reporter for the same thing, and at most 20 reports a day per member.
- The database builds the saved copy from the real content, never from what the browser sends: a listing's text and photo links, a review's rating and text, or the last 50 typed messages of a chat. Automatic messages are left out because they can contain a home address.
- Reports survive if the content or an account is later deleted. Names then show as "Deleted user".
- Only admins can read reports. Admins get an email for each, the same way as disputes.

**Admin → Reports** is a new tab with an unread badge. Each report shows who, about whom, reason, note, and the saved copy. Actions:

- **Take down listing** (listing reports): cancels any request, hides the book, and sends the owner a support message. Not available while an exchange for it is confirmed; settle that first.
- **Delete review** (review reports).
- **Suspend member**, **Message reporter**, **Message reported member**.
- **Close: action taken** or **Dismiss**. Dismissed reports are kept but don't count.

## Blocking

**Where:** next to Report on a chat, a listing and a member's reviews page. A confirmation explains what will happen, including any exchange it affects.

**While a block exists, in both directions**

- No messaging and no requesting.
- Signed in, neither sees the other's listings in Browse, home, Saved, To Be Read matches or by direct link, and no To Be Read alerts are sent.
- Old chats and History stay readable, with the book's title and cover.
- Saved books are hidden, not removed, so unblocking brings them back.

**What each person sees in the chat**

- Blocker: "You blocked this member." with an Unblock button.
- Other person: "You can't message this member." They get no notice. They see the same words when the other member is suspended.

**Blocked members** is a list in Dashboard → Profile, with Unblock. Only the blocker can unblock. If both blocked each other, both must unblock. Support and admin messages always get through.

### Blocking during an exchange

| Exchange | What happens |
|---|---|
| Just chatting | Chat closes |
| Requested | Cancelled, held credits released, book goes back up |
| Confirmed | Becomes an open dispute; credits stay held |
| Confirmed, already in dispute | That dispute stays; the admin sees that a block happened |
| Completed | No change |

A cancelled exchange tells the other person only "This exchange was cancelled," plus that their credits or book are available again. It never mentions the block.

The admin sees the dispute labelled **Blocked during exchange**, with who blocked whom and who had marked the book picked up. The other member sees only "Dispute pending review". Unblocking doesn't close the dispute.

## Settling disputes

Today, Resolve, Unresolved and Delete can each complete an exchange and pay the seller if one person marked pickup over 48 hours ago. These three buttons are replaced:

| Button | Result |
|---|---|
| **Complete: pay the seller** | Exchange completes and the credits move |
| **Cancel: release the buyer's credits** | Exchange is cancelled; the book goes back to the seller, paused |
| **Dismiss** | No merit. The exchange carries on. The dispute is kept but doesn't count |

- Each asks for confirmation, naming the people and the number of credits.
- Complete and Cancel tell both members the result, whatever their notification settings.
- Dismissing an open dispute restarts the 48-hour wait if only one person marked pickup, so credits never move the moment you click. If both had marked it, the exchange completes.
- Dismiss isn't offered on an open dispute if the two are blocked or either is suspended, since they couldn't finish the exchange.
- After settling with Complete or Cancel, a "Doesn't count" switch can take the dispute off the member's record.
- If the exchange isn't confirmed, a single **Close** button replaces Complete and Cancel, because there are no credits to decide.
- Settling can't be undone. Credits can still be adjusted by hand.
- Old Resolved and Unresolved disputes keep their labels and count.

## Member records

The user card lists disputes, reports, and how many people currently block them. It shows claims they filed as well as claims against them, since someone who files constantly is also a pattern.

The Users list shows a **Repeat** flag when any of these is true: counted disputes against them from 2 or more different people, counted reports from 2 or more different people, or blocks by 3 or more people. The flag only informs; nothing happens automatically. Open items count until dismissed.

## Suspending

The admin picks Suspend on the user card or a report, and enters a reason, which only admins see. This replaces the current label that disappears on reload.

**The suspended member** sees a banner on every page: "Your account is suspended. Message support if you have questions." They can sign in, read their dashboard, message support and delete their account. Everything else they try to add or change is refused.

**Everyone else** stops seeing their listings, signed in or not, and can't message or request from them. They drop off the homepage's top readers.

**Their exchanges**

- Requested: cancelled, same as a block.
- Confirmed: becomes an open dispute labelled **Member suspended**, unless one is already open. It counts against the suspended member.

**Lifting a suspension** brings back their listings as they were. Cancelled exchanges and disputes stay as they are. Admins can't be suspended; remove admin access first.

**Known gap until phone sign-up ships:** a suspended person can make a new account with another email.

## Word filter

A short private list of slurs and severe abuse, matched as whole words in any letter case. It refuses listing descriptions, bundle names, reviews, usernames, chat messages and the names and notes of map locations. The message is "Please remove offensive language and try again," and the member keeps what they typed. Book titles and authors are not checked, because real titles can contain such words. Mild swearing is allowed. The list lives in the database so it can be changed without a release. Sean sees the starting list before it goes live, and it isn't stored in the repo.

## Keeping evidence

- **Buyer cancels a request:** today the chat is erased, along with any dispute. If anyone typed a message or a dispute exists, it is now kept as cancelled, readable by both and in History. Otherwise it is removed as today.
- **Seller deletes a listing:** today every chat and dispute about it is erased. If either exists, the book becomes `removed` and disappears from the seller's dashboard, while the chats stay.

## How it works

One new migration block at the end of `supabase/schema.sql`, also saved to `LBE rollout`.

### Data

- `member_blocks`: blocker, blocked, date; one row per pair and direction. Members read only rows where they are the blocker; admins read all. Changed only through functions.
- `reports`: reporter, reported member, kind, target id, reason, note, saved copy, status (`open`, `actioned`, `dismissed`), dates, who closed it, `admin_read_at`, `admin_notified_at`. Admins only. Target ids have no foreign key, so reports outlive the content.
- `disputes`: adds `source` (`member`, `block`, `suspend`), `outcome` (`completed`, `cancelled`, `dismissed`, `closed`), `counts` (default true) and `settled_by`. `reporter_id` becomes optional, since a suspension has no reporter. New settlements use status `resolved`.
- `conversations`: adds `cancel_reason` (`account_deleted`, `member`, `buyer`, `admin`; empty means `account_deleted`) and a start time for the 48-hour wait that `resolve_pickup` uses in place of the pickup mark when set.
- `profiles`: adds private `suspended_at`. Reasons go in an admin-only `suspensions` table, because members can read their whole own profile.
- A private word list table.

### Hiding listings

Replace the public read rule on `listings` with: you own it, or you're an admin, or the owner is neither suspended nor in a block with you. `listing_books` follows its listing. Evaluate the set of hidden owners once per query, not once per row. The helpers live in a schema that the public API doesn't expose, so nobody can call them to find out who blocked them.

`my_exchange_books()` returns title, author, photos, stock cover, city and pickup description for books in the caller's own exchanges. The dashboard uses it instead of reading `listings`. In a chat, "Back to book" is hidden when the book isn't visible.

Functions that skip these read rules must check for themselves: `start_conversation`, `request_book`, `confirm_exchange`, `notify_tbr_matches`, `move_saved_to_tbr`, `home_top_readers`.

### Functions

For members: `block_member`, `unblock_member`, `file_report`, `my_closed_threads` (which chats are closed, as `you_blocked` or `unavailable`), `my_disputed_exchanges`.

For admins, each checking admin access itself: `admin_settle_dispute`, `admin_set_dispute_counts`, `admin_close_report`, `admin_take_down_listing`, `admin_set_suspended`, `admin_member_records`. `admin_list_users` also returns suspension.

- Each does its work in one transaction and locks listings, then exchanges, then profiles, in the same order as the existing functions.
- Blocking must be safe against a request or confirmation arriving at the same moment. Afterwards, no requested exchange between the pair may remain.
- `block_member` returns any dispute it opened so the server can email admins. Suspension doesn't email them, since an admin did it.
- Remove the admins' direct update and delete access to `disputes`, apart from marking them read.

### Privacy of disputes

Members can currently read the whole row of any dispute on their exchange, which would reveal who blocked them. Members will read only disputes they filed. Everyone else learns "this exchange is disputed" from `my_disputed_exchanges`.

### Refusing suspended members

Use a shared guard like `refuse_deleted_member`, on the same tables plus the new ones and photo uploads. Exceptions: support chats, marking notifications read, and account deletion. The chat rule also refuses when either side is suspended or a block exists, but never for support chats.

### Website

- New: report form, block confirmation, Blocked members list, suspended banner, Reports admin tab.
- Changed: `MessagesTab` (closed chats; also show an error and keep the text when a message fails, since today it vanishes silently), listing page, reviews page, `HistorySection` and `cancelledMessage` (wording by `cancel_reason`), `DisputeRow`, the admin Users tab, `app/profile/page.tsx`.
- Server routes for the app to trigger report emails, built like `app/api/disputes/notify`.
- Demo mode shows the new screens, and its buttons do nothing.
- Member screens match the folk-editorial look. Admin screens match the existing admin look.

## Testing

**Database tests** (PGlite, alongside `supabase/tests`)

- Blocks in both directions: messaging, requesting, listings, bundles, alerts, unblocking, both blocking each other, support still works.
- Every row of the exchange table, for buyer and seller, checking credits, holds and listing status.
- Settling: each outcome with no marks, one mark and both marks, before and after 48 hours. Credits move only as chosen, and the daily job can't complete an open dispute.
- A blocked member can't discover the block through any table or callable function, apart from a chat being closed and listings missing.
- Suspended: every write refused except the exceptions; listings hidden from everyone; lifting restores them.
- Reports: saved copy comes from the database, contains no address, survives deletion, and is unreadable by members. Limits work.
- Cancelling and deleting keep evidence. Account deletion still passes its tests, including with blocks and reports.
- Filter: whole words only, titles exempt.
- Members can't call admin functions.

**Screen tests** for each new or changed screen.

**Live check** with two throwaway accounts: block mid-exchange, settle both ways, report, suspend and lift.

## Rollout

1. Run the migration, then deploy straight away. In between, old admin dispute buttons will fail safely, and nothing else should break: the plan must keep the live site working against the new database.
2. Load the word list.
3. Live check.

**Also needed for Apple:** a working support address. `support@littlebookexchange.com` doesn't work until the domain exists. Until then, the in-app support chat is the contact route for members.

## Left to the builder

Exact styling and wording of small labels, file layout, index choices, and how the shared guards are structured.
