# Credit leveling fixes + Instant Wallet 401: session notes (2026-09-30 → 10-04)

Two support reports led to a bug review of the whole leveling system. This file is the record: what we
found, what shipped, what changed in prod data, and what is left. **Keep it local: it names borrowers.**

---

## 1. "She can't create a wallet" (krunongpiano@gmail.com)

**Symptom:** at `/onboarding/wallet` she taps **Create Instant Wallet** and gets *"Couldn't create your
wallet"*. PostHog logs `instant_wallet_failed: Request failed with status code 401`.

**Ruled out:** our `openfort-shield-session` returns 200; the Openfort Supabase provider is healthy (a real
token authenticates); nobody else is failing.

**Root cause, now confirmed in the Openfort dashboard (read-only):**
- She had an earlier account (Supabase `6bff7e64-06ae-48f0-8a51-5c4257736c1d`) that created an Instant Wallet on
  27 Sep 20:54. That account was deleted on 30 Sep, and she signed up again with the same email
  (`0213357a-c839-4420-a414-943018821c76`).
- Deleting a Moodeng user does **not** delete its Openfort user. Openfort has exactly **one** user for her email,
  `usr_UztP3Ocoy9ODq7dODJJDlGj48SiAaBiI`, with **two linked Supabase identities** (old and new) and one wallet
  `pla_0518ca27-f477-4646-9183-e3eee7a19776` (smart account `0x093f0C…7259` on Base).
- The new identity gets attached to the old user and tries to recover the old wallet, whose key share was
  encrypted for the old identity, so Openfort answers 401.
- The wallet looks empty: created and last active in the same minute, no Openfort transactions, never referenced
  by any loan or wallet record in our database (the old account had no loans). I could not read its full address
  to check the on-chain balance, so look at it before deleting.

**Fix (needs a person; it is a permanent delete in Openfort):**
1. Openfort dashboard → Moodeng Credit (live) → Authentication → Users → Add filter, Name is
   `krunongpiano@gmail.com` (the filter is exact-match; the search box does not find her).
2. Open the user, confirm the wallet `pla_0518…9776` holds nothing, then delete the user.
3. She taps **Create Instant Wallet** again and gets a fresh wallet on her new identity.

**Prevention:** deleting a user who has an Instant Wallet must also delete the Openfort user, or the same borrower
re-registering will hit this. There is no automated path for it: the repo has no server-side Openfort API call
(only the Shield session) and accounts are deleted by hand. **Runbook: before deleting a borrower with an Instant
Wallet, delete their Openfort user first.**

**Also noticed: Openfort gas credit is $1.96** (warning icon on the dashboard). Wallet sends are sponsored from
that balance; if it hits zero every Instant Wallet transaction fails. Top it up (Billing → Gas).

**Debugging next time:** PostHog (project 492261, `distinct_id` = Supabase user id) holds the real error in
`instant_wallet_failed.error`; earlier deleted accounts for an email show up under `person.properties.email`.

---

## 2. Credit leveling

### The rule (decided with George)
- **Tiers:** $15 → $20 → $40 → $60 → $80 → $100 → $120 → $140 (max).
- **Credit-building loan:** request your **full current limit** and repay it **in full**. That unlocks the next tier.
- **Trust-building loan:** anything below the limit. It builds your record but **never** levels you up: not when
  principal + interest reaches the limit ($17 at a $20 limit, repaid as $20), and not when small loans add up.
- **Late repayments don't matter for leveling** (most are tech trouble, not the borrower's fault).
- Running out of credit is separate and expected: open loans + a new request can never exceed the limit.

### What was wrong
The code summed all repaid principal and levelled up once that total reached the limit. abigaildepocrypto repaid
$15, then **$17** at a **$20** limit ($15 + $17 = $32 ≥ $20) and went to $40. Lateness also paused leveling.

### PRs
| PR | What | State |
|---|---|---|
| [#1014](https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1014) | Level-up needs principal ≥ limit | merged, deployed |
| [#1015](https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1015) | Lateness ignored; dashboard follows the rule | merged |
| [#1044](https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1044) | Public profile + timeline classify loans with the rule (shared `getFullLimitLoans`) | open, CI green |
| [#1045](https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1045) | Server: atomic limit record, no replay, one delete event, level-up reporting, reminder copy | open, CI green |
| [#1046](https://github.com/Moodeng-Credit/Moodeng-Credit-Main/pull/1046) | Client cleanup (stacked on #1044) | open, CI green |

**Merge and deploy order:** #1045 → deploy the edge functions → #1044 → #1046 (retarget it to `staging` after #1044).
Functions to deploy after #1045: `confirm-loan-payment admin-loan-request-removed admin-ban-user
loan-due-notifications loan-funded-notification loan-overdue-notifications loan-repayment-received-notification`
(`supabase functions deploy <name> --project-ref qplmmxynzxzkfxtayoqr`). Until the new `confirm-loan-payment` is
live, the Repay "Level N unlocked" celebration just doesn't show (cosmetic).

### Bugs found by the review, and the fix
1. **Milestone awarded for a trust-building loan.** The milestone trigger fires when a loan is marked Paid, but the
   limit the loan is measured against (`credit_limit_at_repayment`) was written in a *separate* later update, so the
   check replayed the loan from $15. Reproduced on prod in a rolled-back transaction (borrower at $20 repays a $15
   loan: awarded). Fixed: `record_loan_payment` records the limit in the same update.
2. **Milestone awarded to unverified borrowers** by the same replay fallback. Fixed: backfilled older loans, removed the
   fallback from the DB function, edge function and app.
3. **One admin removal triggered a 30 minute repost cooldown.** The delete trigger logs an event and so did two admin
   functions; the cooldown blocks at 2 rows. Fixed with a unique index per loan and `on conflict do nothing`.
4. **Public profile and Progress History mislabelled loans** (first loan at each tier amount counted as
   credit-building) and missed late level-ups. Fixed in #1044.
5. **Silent skipped level-up** if the limit changed mid-repayment: now a Discord alert.
6. **Referral boost off the ladder** (e.g. +$10 gives $25, then the next tier jumps to $60): DB constraint plus form
   validation. Valid boosts: +5, +25, +45, +65, +85, +105, +125.
7. **Repay celebration** compared limits in app state; now uses the server's `creditLevelUp`.
8. Reminder pushes promised/threatened "your credit level"; levels never drop. Reworded to "good standing".
9. Dead code removed: the orphaned `updateLoanStatus` thunk (last client copy of the old rule), the unrouted old
   Dashboard and its "Repay on time to reach Level N" text, the tier-amount helpers.

### Applied to prod (migration files are in #1045)
`record_loan_payment` (limit recorded atomically), backfill of `credit_limit_at_repayment` (12 loans, 6 borrowers;
3 hand-set test accounts skipped), `is_trust_milestone_complete` (no replay), `referral_codes_boost_lands_on_tier`,
unique `loan_request_delete_events(loan_id)` + tolerant trigger (3 duplicate rows removed). Each was tested in a
rolled-back transaction first.

### Data corrections on prod (all in `admin_audit_logs` with full row snapshots, reversible)
- **abigaildepocrypto:** limit 40 → **20**; her $38 request deleted (not notified); "reach level three" (50 pts)
  revoked, now 160 pts (still has both rings).
- **nove08, vincentwamar26-d8ac5c:** revoked "first on-time repayment" + "full-limit" (50 pts each). Both were
  awarded when their loans were *refunded* to the lender (a refund reads back as Paid). They are now at 35 pts, below
  the silver ring threshold (50), so that ring was removed too.
- **Emma_Moodeng:** stale `credit_progression_paused` cleared.

### Edge cases checked
| Case | Result |
|---|---|
| Below limit, principal + interest = limit | No level-up |
| Several small loans adding up to the limit | No level-up |
| Full-limit loan repaid late | Levels up |
| Request above limit; full-limit loan while another loan is open | Impossible (`enforce_borrower_credit_limits`) |
| Paid in instalments | Evaluated on the final payment |
| Same repayment confirmed twice | Rejected, no double level-up; the `cs` write is compare-and-set |
| Unverified borrower | Never levels up; no limit recorded; no milestone |
| At $140 | Stays |

Referral boost: `redeem_referral_code` adds the boost once, capped at $20 for a borrower at $15 (all live codes are +$5).

### Where the rule lives
`supabase/functions/_shared/creditAndPoints.ts` (`evaluateCreditProgression`, used by `confirm-loan-payment`, the
**only** writer of `users.cs`; a DB trigger blocks client writes) · `src/lib/creditLeveling.ts` (client mirror and
`getFullLimitLoans`) · `private.is_trust_milestone_complete` (DB) · `supabase/functions/_shared/trustPointRewards.ts`.

---

## Decisions I made that you may want to change
- **Did not drop `users.credit_progression_paused`.** ~10 triggers/functions reference it (risk score +30, a public RPC,
  the privileged-column guards, signup reset). Rewriting them isn't worth an unused boolean. It is simply never written.
- **Left "repay on time" in the guides, FAQs and support-bot copy.** It's accurate that on-time repayment earns Pandesal
  points, and nothing says lateness blocks leveling (grepped). Say so if you want it softened to "repay it in full"; it
  is ~60 strings in two languages plus the generated support-bot knowledge.
- **Test accounts still level up on test loans.** Looked like a bug, but test accounts use it to QA the level-up flow.

## Still open
1. **Delete krunongpiano's Openfort user** (section 1), then ask her to retry. Top up the Openfort gas credit.
2. Merge and deploy the three PRs (order above).
3. The "Repay a full-limit credit-builder" milestone still requires **on-time** repayment, while leveling doesn't.
   Intentional for now (it rewards on-time behavior); decide if it should match.
4. Minor race: two final payments on one loan landing at the same instant could run progression twice; the `cs`
   compare-and-set makes it harmless.
