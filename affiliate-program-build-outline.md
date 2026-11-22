# Affiliate program: $5 per friend after your first repaid loan (build outline)

Written 2026-11-14 as a handoff. Nothing has been built, committed or applied yet.

## The goal

When a borrower repays their first loan, they become an affiliate. They get a code and earn **$5 USDC for each friend who signs up with it and repays a loan**. They hear about it on the "You're paid" screen, on the dashboard and in the repaid email. Sharing works on Instagram as well as WhatsApp and Facebook.

## Decisions taken (the first chat's recommendations, which George said to build)

1. **One program, not two.** The $5 cash **replaces** the "Pay zero interest" interest refund.
   - Reuse each borrower's existing personal invite code (`borrower_invite_codes`, `friend_referrals`) instead of creating admin-style `referral_codes`. Every borrower already has a code, so no second code and no double pay.
   - Keep the `referral_codes` system (Belle-style codes on `/affiliate`) as it is.
2. **$5 flat per friend**, paid when the friend repays a loan. Nothing is paid at sign-up.
3. **Instagram: sharing and tracking first.** Instagram DMs come later.

## What exists today (checked in code and on the live DB)

### Personal invite codes

- Every borrower gets one via `public.get_my_invite_code()` (migration `supabase/migrations/20260924160000_friend_referrals_and_vouchers.sql`), in the format `AAAAAA12345`.
- `public.friend_referrals` (id, referrer_user_id, referred_user_id, code, created_at) records who invited whom, from the invite link or the code typed in the loan form.

### Interest refunds (the program being replaced)

- Migration: `supabase/migrations/20261101120000_referral_interest_refunds.sql`.
- Table `public.interest_refunds`:
  - Columns: user_id, friend_referral_id (unique), loan_id (unique), interest_usd, amount_usd, status pending/sent, tx_hash, sent_at, sent_by.
  - Constraint `interest_refunds_amount_positive`: `amount_usd > 0 and amount_usd <= interest_usd`.
- `app_private.queue_interest_refunds(p_inviter)` pays the inviter's latest repaid loan's interest, capped at $5, with one refund per friend and one per loan. It waits until the inviter has repaid a loan.
- Trigger `queue_interest_refunds_on_repayment` on `loans` runs it for both the borrower (as inviter) and their inviter.
- `app_private.is_fully_repaid_loan(loans)` is the shared "fully repaid" test.
- `public.get_my_interest_refunds()` feeds the `/refer` page tracker.
- Telegram card: `supabase/functions/referral-payout-telegram-notification/index.ts`, `handleInterestRefund` (around lines 79–135). Its copy says "interest refund" and shows the inviter's loan interest.
- Admin page: `src/app/admin/InterestRefundsSection.tsx` (Admin → Referral codes → Interest refunds owed, Sent button), plus `src/app/admin/adminSupabase.ts`.

### Live data (2026-11-14)

| Item | Count |
|---|---|
| `friend_referrals` rows | 1 |
| `interest_refunds` rows | 1, still pending |
| `borrower_invite_codes` | 87 |
| Borrowers with a fully repaid loan | 20 |

The switch is low risk. Leave the one pending refund as it is (the team pays it as before).

### Borrower UI

- `/refer` page: `src/views/referral/InterestReferralPage.tsx`, titled "Pay zero interest". It has the code, Copy, an "Invite friends" button opening `ShareSheet`, a How it works section and a friends tracker.
- Data helpers: `src/lib/friendReferrals.ts`, lines 253–295 (`InterestRefundFriend`, `parseMyInterestRefunds`, `getMyInterestRefunds`).
- Dashboard banner: `InterestReferralBanner` in `src/views/dashboard-v2/components/DashboardV2Banners.tsx` (around line 75, EN + FIL copy). It is used in `src/views/dashboard-v2/DashboardV2.tsx` around line 205 and links to `/refer`.
- The Request Board has a "Pay zero interest" card when the credit line is maxed: `src/views/dashboard/RequestBoard.tsx` (search "zero interest" or "/refer").
- Share sheet: `ShareSheet` and `SHARE_TARGETS` in `src/views/dashboard-v2/DashboardV2Rewards.tsx`, lines 366–468.
  - Targets: Embed (native share), WhatsApp, Facebook, X, Email, Reddit. **No Instagram.**
  - `SHARE_TITLE` still says "Free meal for both of us".
- Invite link builder: `buildInviteLink` in `src/views/dashboard-v2/dashboardV2Model.ts`.
- "You're paid" screen: `src/views/repay/Repay.tsx` around line 1963 (step-by-step repay) and around line 2003 (Walt repay).
  - It shows the amount, new limit, Pandesal points, `RepayStreakCelebration`, then a gold "Borrow again" or "Pay next loan" button and a "Home" button.
  - Preview it at `/repay-preview?paid=1`.

### Notifications

- `supabase/functions/loan-repayment-received-notification/index.ts` sends the borrower email via `buildLoanNotificationEmail('repayment_received', …)` (around line 250), Indonesia Telegram, the lender message and the team feed.
- The email template lives in `_shared` (find `buildLoanNotificationEmail`).

## Build steps

### 1. Migration: switch refunds to $5 cash

New file, e.g. `supabase/migrations/20261115120000_affiliate_cash_per_friend.sql`.

1. Add `kind text not null default 'interest'` to `interest_refunds`, with a check that it is `'interest'` or `'cash'`. Keep the table name so the admin page and Telegram card keep working.
2. Replace `interest_refunds_amount_positive` with:
   `amount_usd > 0 and (kind = 'cash' or amount_usd <= interest_usd)`.
   Alternatively, make `interest_usd` nullable for cash rows.
3. Rewrite `app_private.queue_interest_refunds(p_inviter)`.
   - **Inviter gate:** the inviter has at least one fully repaid loan held 24h or more (`repaid_at - funded_at >= 24h`, the same rule as streak rewards).
   - **Friend:** the friend has a fully repaid loan that is not funded by the inviter, not a test loan, and held 24h or more.
   - If both hold, insert `(user_id, friend_referral_id, loan_id = null, interest_usd = 0, amount_usd = 5, kind = 'cash')` with `on conflict do nothing`. That gives one payout per friend.
   - Drop the "one per loan" pairing. `loan_id` unique still allows many nulls.
   - Optional: honour `app_private.voucher_blocked_users`.
4. Update `get_my_interest_refunds()`:
   - Add `isAffiliate` (inviter has a repaid loan held 24h or more) and `rewardUsd: 5`.
   - Return `totalEarnedUsd` (sent) and `owedUsd` (pending).
   - Keep the old keys so an old app still parses.
5. Keep `revoke` and `grant` lines matching the original migration.
6. Apply on project `qplmmxynzxzkfxtayoqr` via the Supabase MCP after the PR merges, then test:
   - Simulate with a test friend loan in a transaction and roll it back.
   - Check `pg_get_functiondef` against the file.

### 2. Telegram card and admin page

- In `referral-payout-telegram-notification` → `handleInterestRefund`, when `kind = 'cash'`:
  - Write "💸 Pay {who} $5 USDC now — affiliate reward (friend {friend} repaid)".
  - Drop the interest/loan line.
- `InterestRefundsSection.tsx`: rename it "Affiliate payouts owed" and show the kind.
- The project is at the edge function cap, so edit this existing function and add no new one.
- Diff the live function code before redeploying.

### 3. `/refer` page becomes the affiliate page

In `InterestReferralPage.tsx`:

- Title "Earn $5 per friend", body "Your friend repays a loan, you get $5 USDC."
- Steps:
  1. Your friend signs up with your link or code.
  2. They repay a loan (one you didn't fund).
  3. We send you $5 USDC.
- Before the first repaid loan (`isAffiliate` false), show a locked state: "Repay your first loan to unlock". Keep the code visible, since a friend's sign-up still counts and gets paid once the inviter unlocks.
- Tracker labels: "$5 sent", "$5 on the way", "Waiting for them to repay".
- Header total: earned.
- Update `src/lib/friendReferrals.ts` types and the parser, and the sample data used for the preview.
- Follow borrower UI rules: few words, one gold button per card, Moodeng art banner.

### 4. Entry points

- `InterestReferralBanner`: EN "Earn $5 per friend" / "Invite friends who borrow and repay." / CTA "Invite". FIL "Kumita ng $5 bawat kaibigan" / CTA "Mag-imbita".
- Request Board maxed-out card: same copy change.
- "You're paid" screen (`Repay.tsx`, both variants): add an affiliate card **under** `RepayStreakCelebration`.
  - Wording: "You're an affiliate now 🎉 Earn $5 per friend", with one button "Invite friends" that goes to `/refer` or opens `ShareSheet` directly.
  - Show it only once the user qualifies (the first repaid loan held 24h or more). Easiest is a field from `get_my_interest_refunds()`, or show it on every repay.
  - Don't add a second gold button to an existing card. Make it its own card.

### 5. Instagram sharing and tracking

- Add `{ id: 'instagram', label: 'Instagram' }` to `SHARE_TARGETS`. Instagram has no web share URL, so on tap:
  - Copy the link and caption to the clipboard.
  - Show a toast: "Link copied — paste it in your Instagram story or DM".
  - Then open `instagram://story-camera` on mobile, falling back to `https://instagram.com`. Use `navigator.share` first when it is available.
  - An icon asset is needed. Use a plain Instagram glyph like the other tiles, in `DASHBOARD_V2_ASSETS`.
- Change `SHARE_TITLE` from "Free meal…" to "Join me on Moodeng Credit".
- Tracking:
  - Add `&src=ig` (and `wa`, `fb`, etc.) to the invite link per target.
  - Check that the invite landing or sign-up tracking stores the source. Sign-up tracking tags live in the sign-up flow and `landing/site.js` (see memory "Sign-up tracking + Post links").
  - The Instagram in-app browser is already handled by `src/lib/inAppBrowser.ts`, which steers to phone or email sign-up.
- Later, not in this PR:
  - Instagram DMs need a Moodeng Instagram business account connected in SendPulse.
  - Check whether its bot can run beside the Messenger one and what its messaging window is.
  - Add an "Instagram handle" field on the profile so the team can DM.
  - There is no Instagram login, and none is planned (it would need a new Meta app).

### 6. Repaid notifications

- Borrower repaid email (`buildLoanNotificationEmail('repayment_received')`): add one line, "You can now earn $5 for each friend who borrows and repays → moodeng.app/refer". Only add it when this was their first counted repayment, or always.
- Push, Telegram and Viber repaid messages, if they exist for borrowers: same one line.
- Messenger only works inside the 24h window. WhatsApp needs a new approved template. For now, George or Emma send a saved message from the admin WhatsApp inbox, like the chat with Jane.
- Optional: an admin "Repaid, not yet invited" list to work from.

### 7. Check and ship

- `pnpm run type-check`, `pnpm run lint`, `pnpm test` (fix any `friendReferrals` / `InterestReferralPage` tests).
- Screenshot `/refer` in the preview (`InterestReferralPage sample`), the "You're paid" screen (`/repay-preview?paid=1`) and the share sheet.
- Open a PR to `staging`. Merge once CI ("build (24)") passes.
- Before merging, recheck the head SHA and `gh pr view N --json files`, then merge with `--match-head-commit` (see the repo malware memory).
- After merging, apply the migration live and redeploy the Telegram function (diff live first).

## Repo state left by the first chat

- A git worktree was created at `../Moodeng-affiliate` on a new branch `feat/affiliate-after-first-repay`, cut from `origin/staging`. It has **no changes**.
  - Use it, or remove it with `git worktree remove ../Moodeng-affiliate && git branch -D feat/affiliate-after-first-repay`.
- The main checkout is on `fix/admin-fund-loan-reply-first` with uncommitted edits to `supabase/functions/admin-fund-loan/index.ts` that aren't part of this work. Don't build this there.

## Open questions for George (the defaults above are used if he says nothing)

- Should a friend who signed up **before** the inviter repaid still pay out once the inviter repays? Default: yes.
- Should the affiliate card show on every repay, or only on the first? Default: every repay, since it's cheap and a reminder.
- Do the invited friend's own loans need to be held 24h? Default: yes, same rule as streaks.
