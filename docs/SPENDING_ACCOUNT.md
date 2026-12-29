# The account they spend from

No call before we have seen a month of the account a person really spends from (George, 2026-12-28), and since 2026-12-29 the yes for a call or for a loan is locked without it.

## What counts as seen

Worked out from all their money histories after every read (`supabase/functions/_shared/spendingAccount.ts`), one row a person in `public.spending_seen`:

1. 25 days or more of an account with real payments in it, not older than 60 days, and
2. less than ₱1,000 going to a wallet (GCash, Maya, GoTyme, MariBank, ShopeePay) or to an account in their own name that we have not seen a month of, and
3. not a big part of the money (₱5,000 or more and a quarter of it) leaving in transfers that do not say where.

What is left out, so nobody is held for somebody else's account:

- a line with another person's name or initials on it is a payment to that person;
- "InstaPay GXI ****1234": GXI is GCash, SEA is MariBank. An account number paid only once is as often another person, so it counts only under point 3;
- the same amount coming into another account we have, that day or the next, is that payment.

## The one rule

`app_private.spending_state(user)` = `seen`, `missing` or `checking`. The automatic yes, the call offer, the checklist, the Telegram card and the admin buttons all read it. Switch: `telegram_bot_settings.spending_first`.

## The lock

- Admin: `public.decide_pre_screening` refuses a yes, and the button is grey and says what is missing.
- Telegram: ✅ answers what is missing and saves nothing.
- Loan: every "approve for loan" asks `loanLock` (`_shared/spendingRule.ts`): the person page, the Calls list, the call sheet, "approve after all", the Telegram buttons. "Showed up" still saves that they came, the loan waits, and "Approve for loan" on the Calls list finishes it later. Not for people who can borrow already, and not for Indonesia, which has its own papers.
- An exception: only the user ids in `telegram_bot_settings.spending_exception_by`, on the admin pages. Nobody when it is empty.
- A no is never locked. Nobody is turned down for this, and a borrower only ever hears what is missing.

## Going live

1. Upload `kyc-cross-check`, `telegram-webhook` and `admin-call-approvals`. `check-loan-input` has no way to a yes, so it can wait.
2. Run `20261229190000_spending_account_lock.sql` and set `spending_exception_by`. It has everybody who counted as seen looked at once more.
3. Merge the page.

Tests: `spendingAccount.test.ts`, `loanLock.test.ts`, `src/test/useCallDecisions.test.ts`, `supabase/tests/spending_account_first.sh`, `supabase/tests/spending_account_lock.sh`.
