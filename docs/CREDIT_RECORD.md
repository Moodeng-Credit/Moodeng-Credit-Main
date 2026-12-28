# Credit record

**Status, 2026-12-22: items 1 to 5 of "What must be built first" are built and on the live database, and
the `credit_record` switch is `on`: every borrower sees the card and can share. It went on after visitors
with no account stopped getting names, usernames and wallet addresses (George, 22 December: "hide names
and wallets first, then turn the record on"). See "Built so far" below.** The home page in `public/landing/`
was trimmed the same day so it says only what is true today: it shows a sample record and what goes
on it, and it does not promise the payslip path or an agency flow. The "Take it with you" section and
the "Who can see my record?" answer went back on the home page on 22 December, when sharing went on
for everyone. The parts still cut (the "Show it to" chips, the
"It starts with your payslip" screens, the agency steps and the `/agencies` page) are in commit
`f42c577e7` and come back as each piece below is built.

Pictures: [the shared page](pr-assets/credit-record-page.jpg) and
[the screens in the app](pr-assets/credit-record-in-app.jpg).

## What it is

A page that shows how a worker repays her Moodeng loans. She keeps it when she changes agency or
client, and she chooses who sees it: a landlord, an employer, a new client, another lender.

It is Moodeng's own record. It is **not** a credit score and we do **not** report to a credit bureau.
Always say "credit record".

## The shared page

One page, no sign-in, opened from a link like `moodeng.app/r/7KQ2-M4XD` or from a QR code on the PDF.

| On the page | Where it comes from |
| --- | --- |
| Name: first name and last initial ("Kristine D."). Full name only if she turns it on. | `users` |
| "ID verified" | KYC passed |
| "Payslip checked" | payslip path (PR #2400), only when it really was checked |
| Job ("Virtual assistant"), only if she turns it on | her own choice |
| "6 loans repaid. 5 on time." | counts below |
| One stamp per repaid loan, newest last, with its date. Yellow tick = on time. Outlined "Late" = late. | loans |
| Loans repaid, On time, Late (with "Paid 4 days after the date"), Not paid, Open now ("Not due yet") | loans |
| "Building since September 2026" | month of her first funded loan |
| "How to read this" (the three meanings below) | fixed text |
| "Shared by Kristine on 20 December 2026. Check it is real: open moodeng.app/r/… yourself. She can turn this link off at any time." | share row |

**Never on the page:** loan amounts, the reason for a loan, her pay, her papers, where she works
(unless she adds her job), her lenders, her limit, her username, any link to her profile.

### The three meanings (exact words)

- **On time.** Paid in full by the end of the day it was due.
- **Late.** Paid in full, but after the day it was due.
- **Not paid.** A loan that was never paid back.

Late stays on the record. It is never softened or hidden.

## The numbers: one rule

Today the code has three different ideas of "on time". The record must use **one**, the strict one:

| Rule | Where | Meaning |
| --- | --- | --- |
| Strict (use this) | `app_private.is_loan_repaid_on_time(loans)`, migration `20261116120000` | Fully repaid before the end of the due day; a two-payment loan never missed a part |
| Grace | `app_private.is_loan_repaid_in_grace(loans)`, migration `20261201180000` | Paid within 48 hours after (`late_grace_hours()`); used for limit growth only |
| Public label | `wasRepaidPublicLate` / `isPublicDefault`, `src/utils/loanOverdue.ts` | Says "Late" only after 3 days (`PUBLIC_LATE_GRACE_DAYS`) |

So a loan paid one day after its date is **Late** on the record, even though the profile page today
would not label it late. This is a decision for George (see open decisions).

Loans that count: funded loans only. Leave out `loans.is_test = true` and loans with
`loans.refunded_at` set. A loan that is open and not yet due is "Open now", not a stamp.

## In the app: "My record"

Four screens (see the picture):

1. **Home card.** "My record", the same sentence and stamps as the shared page, a "Share my record" button.
2. **Sharing.** "Anyone with the link can see the page. It never shows amounts, your pay or your papers."
   Two switches (show my full name, show my job), the link, Copy link, Save as PDF, Turn this link off.
3. **Before the first repayment.** Empty slots. "Your record starts with your first repayment."
   Sharing is off until then.
4. **After a late payment.** "This payment was 4 days late. It is on your record and it stays there.
   Anyone you share it with will see it."

## Sharing: how it should work

- A share row per worker: random code, created at, turned off at, the two switches. Its own table.
- The page reads through one server function that takes the code and returns only the fields in the
  table above. It never returns a user id or username.
- Route `/r/:code`, `noindex`. A turned-off or unknown code shows one neutral line, nothing else.
- PDF: the same page with the QR code and the date.
- Consent: she turns sharing on herself, on the sharing screen, after reading what shows.

Why its own function: a funded loan can be read only by its borrower, its lender and admins (see "Who can
read loans" below), so a visitor's page needs a function that returns the counts and nothing else.
`/user/:username` (`src/App.tsx`, public route) shows a username, a limit and any open request. The record
page must never lead there.

## What must be built first

Each cut part of the home page comes back when its piece is built:

1. Record numbers from the one strict rule, without test and refunded loans.
2. "My record" card and the four screens in the app.
3. Share link: table, server function, `/r/:code`, noindex, turn off.
4. PDF with QR code.
5. The consent step on the sharing screen.
6. Payslip path (PR #2400) switched on, and real screenshots in the "It starts with your payslip" section
   in place of the three drawn screens.
7. More real words from VAs and BPO workers, with each person's OK. Not a blocker any more: the three placeholder slots are gone, and one real Messenger message from a call center agent is on the page (text only, no name, no photo). Never use photos people sent for our checks, blurred or not.
8. For `/agencies` and the companies section: the confirm step (works here + payday), the payday list,
   the worker's consent up front, taking the repayment from pay, automatic when paid in USDC, and where
   "Talk to us" goes.
9. A due date that moves when the real payday moves. Today the date is fixed (7 to 31 days), and the
   home page says so: "Late pay does not move your date."
10. A log of late paydays per employer: how many days late, and whether the pay landed.

When `/agencies` comes back (from commit `f42c577e7`): remove the `noindex` tag, the "Draft, not live" line
and the three flags, and add its route to `vercel.json` again.

## Built so far (items 1 to 5, switch `on`)

Everything sits behind one switch, `telegram_bot_settings` key `credit_record`: `off` (default), `test`
(only accounts marked `users.is_test`), `on`. While it is off the app shows nothing, and every function answers nothing.

On live since 20 December 2026 at `test`, and `on` since 22 December 2026. Checked on 20 December at `test`:
a visitor with the public key gets nothing for an unknown code and cannot call the other functions or
read the table; `/r/<code>` on the live site shows the neutral line and sends the no-index and
no-referrer headers; a real borrower gets "off"; a test account with a checked ID gets the card. The
whole sharing path (turn on, open as a visitor, turn off) ran on live inside a block that was undone, for
a borrower with five repaid loans: the visitor got only the fields of the page, with no user id and no
username. Across all borrowers the record counts match a count by hand (76 repaid: 72 on time, 4 late).
Not checked: the card on screen for a signed-in test account, and a real shared page on the live site. No
test account has both a checked ID and a repaid loan, so none can share.

| Piece | Where |
| --- | --- |
| Table, counting, share link, the five functions | `supabase/migrations/20261220240000_credit_record.sql` |
| The only counting rule | `app_private.credit_record_loans` / `credit_record_numbers` (uses `is_loan_repaid_on_time`) |
| The page, no sign-in | `/r/:code` → `src/app/r/page.tsx`, `src/components/creditRecord/RecordDocument.tsx` |
| Home card, sharing sheet, "See all" | `MyRecordCard.tsx`, `ShareRecordSheet.tsx` in `src/views/dashboard-v2/components/`, `/record` |
| PDF with QR code | `src/lib/creditRecordPdf.ts` (one A4 sheet, the QR block is a link) |
| Turn the link off while held on the repay screen | `src/components/creditRecord/RecordLinkOffRow.tsx` |
| Fixed words, parsers | `src/lib/creditRecord.ts` |
| Tests | `supabase/tests/credit_record.sh` (75 checks), `src/test/creditRecord.test.ts`, `src/test/creditRecordCalls.test.ts` |
| Samples to look at | `/r-preview/sample`, `/r-preview/rough`, `/r-preview/none`, `/record-preview`, `/dashboard-v2-preview?record=1` (also `shared`, `new`, `late`, `overdue`, `rough`, `noid`) |

How it behaves:

- Name: from the checked ID only (first name and last initial). No passed ID check, no sharing.
- "Payslip checked" is never shown yet: it waits for the payslip path (PR #2400).
- Job: one of five fixed choices (Virtual assistant, Call center agent, BPO worker, Freelancer, Employee). No free text.
- A link that was turned off stays dead. Sharing again makes a new code. At most 10 new links a day.
- Overdue: "Overdue now: 1" with "5 days past the date", from the first day after the date. After 30 days it
  counts under "Not paid". Paid later: a Late stamp with the real number of days. The link keeps working.
- A blocked-for-good account, or an ID that is no longer active: the page shows the neutral line.

**Who can read loans.** An earlier version of this page said anyone can read `public.loans`. That was
wrong for live. Since 17 August 2026 a visitor, or a signed-in person who is not part of a loan, reads only
open requests and notes that are for sale. Borrower and lender read their own loans; admins read all. The
August change was applied straight to live and was missing from the repo. Migration
`20261220230000_loans_public_read_unpaid_only.sql` adds it and closes one gap: a paid loan that still
carried the for-sale flag could be read by anyone (one loan). After it, nobody outside a loan can read the
day it was paid from the database. Tests: `supabase/tests/loans_public_read.sh`.

Since 22 December 2026 that listing rule is for people with an account only: see the next paragraph.
With `20261225212010_held_requests_and_team_rows.sql` a request on hold is not part of the listing: its
borrower, the lender on the loan and the team read it. Tests: `supabase/tests/held_requests_and_team_rows.test.sql`.

**Visitors with no account get no names and no wallets (22 December 2026).** The record prints the first
name and last initial from the checked ID. Until 22 December a visitor could read every username and
display name (`public_user_profiles`) and, on every open request, the borrower's user id and wallet
address (`loans`). A name was often enough to find the same borrower's profile (on 20 December, for 21 of
the 40 borrowers with a repaid loan the display name started with the same first name), and a wallet
address shows on Base the days it paid, which match the stamp days on a record. Either way led from a
shared record to a username, an amount and a reason.

Migration `20261222180000_visitors_no_names_no_wallets.sql` closes both. A visitor is someone with no
account: signed out, or a guest session (a sign-in without an email, which anyone can start). For a
visitor:

- `public_user_profiles` returns no rows (a guest still reads their own).
- `loans` returns no rows. The public screens ask two functions instead, `visitor_request_board()` and
  `visitor_loan_card(loan id)`, which give the amount, what to pay back, the reason and the dates of an
  open request (or of a note that can still be bought) and nothing else: no name, username, user id,
  wallet address, hash, on-chain id, limit, salary day or hold reason. The list of columns is a
  whitelist, so a column added to `loans` later stays hidden until it is named there.
- `get_user_id_by_username` answers nothing.
- On screen: the request board and `/lend/loan/<id>` say "a Moodeng borrower", and `/user/<username>`
  (with its two sub-pages) says "Sign in to see this profile".

Tests: `supabase/tests/visitor_reads.sh` (50 checks), `src/test/visitorReads.test.ts`.
Pictures: [before and after](pr-assets/visitor-reads-before-after.jpg).

Not changed, on purpose:

- A person with an account sees what they saw before: names and usernames of other people, and on an open
  request the borrower's wallet address (funding needs it). Making an account is open to anyone, so this
  is a door with a sign-in on it, not a wall. Closing it further means deciding what a lender may see
  before funding.
- Limits: `get_public_credit_limit` still answers anyone who has a user id. A visitor no longer gets user
  ids from us.
- The home page's "Just funded" list: amount, group, day and rounded wait of the last six funded loans (no
  initials and no clock time since 28 December 2026).

## Open decisions (George)

- Decided 2026-12-20: the strict on-time rule (one day late shows as Late), and an overdue loan gets its
  own "Overdue now" line, counts as "Not paid" after 30 days, and the link stays on.
- The three flagged answers on `/agencies`: a VA leaves before payday; the company pays its staff late;
  where "Talk to us" goes.
- First loan amount for payslip sign-ups (the page shows $15 → $16.50 as the example).
- A Filipino read of "sideline", "illegal OLA" and "call center".

## Copy rules for anything about the record

- "Credit record", never "credit score". Never say we report to a credit bureau.
- Never "no papers", "no payslip" or "skip checks". An agency's confirmation is one more signal; we
  still check every worker.
- Never print how limits grow or a fixed ladder.
- 10% per loan. No discounts.
- No "partnered with", no employer names or logos, no repayment counts from small groups.
- Being late is serious. An employer paying late does not make it fine to pay us late.
- Samples are marked "Sample": invented name and numbers, no photo of a real person.
