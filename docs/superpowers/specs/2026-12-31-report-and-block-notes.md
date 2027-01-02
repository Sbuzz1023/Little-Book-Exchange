# Report, block, suspend and verified phone sign-up: design notes

**Status: discussion notes, NOT an approved design.** Next step: write the full design, get Sean's approval, then a build plan. Part 2 of iPhone project 2 (App Store requirements).

## Decided by Sean
- Members can block and unblock.
- A block in the middle of an exchange, before credits have moved, goes to the admin as a dispute. The admin decides.
- Disputes stay saved in the admin panel under the user, to spot repeated abuse.
- The phone number exists to spot repeat users. It is required **and verified at sign-up**. Browsing stays free without an account.

## Proposed, and Sean liked the overall idea (confirm details in the design)
**Report:** separate from Dispute. On a chat, listing, review or member, at any time, with a reason and optional note. New Reports section in admin with the reported content attached. The reported person isn't told who reported them. Reporting offers to block too.

**Block:** from a chat, listing or reviews page. Neither can message or request from the other, and signed-in they don't see each other's listings. The blocked person isn't notified; sending shows "You can't message this member." Only the blocker can undo it, from "Blocked members" in Profile. Old messages stay.

**Block during an exchange:**
- Requested, not confirmed: cancels, held credits released.
- Confirmed, credits not moved: freezes as a dispute labelled "Blocked during exchange", credits stay held, shows who blocked whom and any pickup marks.
- Completed: no change.

**Settling disputes:** two new buttons, Complete (seller gets the credits) and Cancel (buyer's credits released). Both members are notified. Today Resolve doesn't decide who gets the credits.

**Record per user:** the user card lists disputes, reports, and how many people have blocked them. The Users list flags repeat cases. Claims filed are counted too. Replace the permanent Delete on disputes with Dismiss (kept, but doesn't count).

## Proposed, not yet confirmed by Sean
- **Suspend:** can sign in and message support only; listings hidden; confirmed exchanges become disputes. Today the admin Suspended status only changes the label on screen until reload.
- Basic filter for offensive words (Apple also looks for this, and for a working contact address).
- **Sign-up:** form, then a texted code, then the account is ready. Until verified: no posting, requesting or messaging. Current members see the code screen at next sign-in. Wallet and welcome notice drop "Verify phone".
- Suspended numbers are refused at sign-up. Deleted members with reports or disputes keep a scrambled number on the record, so a new account with that number is flagged "Returning member". One number per live account.
- Limit on codes requested, and an "are you human" check on sign-up.
- Privacy policy must say scrambled numbers are kept after deletion, and why.

## Blocked on setup outside the code
1. **Text messages.** Tapping Verify Phone on the live site on 2026-12-31 showed `{}`: a 5xx answer from Supabase Auth (auth-js turns it into "{}"). Public settings show `phone: false`, no code was created, and no account has ever verified a phone. Likely never set up; Supabase Logs > Auth would confirm. Recommended: Twilio Verify (US: $0.05 per success + $0.0083 per text; Twilio's docs say Verify can be used instead of A2P 10DLC registration). In Supabase: Authentication > Sign In / Providers > Phone, choose Twilio Verify. Keep the balance low with auto-recharge off.
2. **Email domain.** "Confirm email" is off in Supabase, so every email shows as verified. Needs a domain set up in Resend first. `littlebookexchange.com` wasn't in DNS on 2026-12-31, yet the homepage's Email Support button uses it.

Also to fix: show a proper message instead of `{}` when a text can't be sent (`lib/actions/verification.ts`).
