# How Moodeng credit limits, games and rewards work (written for an LLM)

<!--
Purpose: paste this whole file into an AI (support bot, coding agent, analyst) so it knows the rules.
Status as of 2026-11-28. Sections are marked LIVE (running now) or PROPOSED (not built, waiting for George).
Source of truth in code: supabase/functions/_shared/creditAndPoints.ts, _shared/repaymentFollowUps.ts,
src/config/creditTiers.ts, app_private.limit_ceiling (SQL). If this file and the code disagree, the code wins.
Findings behind it: docs/LIMITS_AND_GAMES_RESEARCH_2026-11-28.md
-->

## 0. Rules for the AI reading this

- Never tell a borrower that lower or higher incomes get different ladders, steps or odds. Say: "Each full-limit loan you repay on time raises your limit. Your Dashboard shows your next one."
- Never quote "+$10" or any tier table to a borrower. Only their own next number, which the app shows.
- Never promise a specific future limit unless the app already shows it.
- Show money in pesos where you can (≈ ₱58 per $1). Show times in the borrower's time zone; for the team, Bangkok time.
- Treat everything marked PROPOSED as not true yet.

## 1. Words

| Word | Meaning |
|---|---|
| Limit (`users.cs`) | The most a borrower can borrow now, in USD |
| Full-limit loan | A loan for the borrower's whole current limit. Only these raise the limit |
| Ceiling | The highest a borrower's limit can grow to, set by income (`app_private.limit_ceiling`) |
| Track A | Joined before 2026-10-01 (Bangkok). Old ladder |
| Track B | Everyone else. New ladder |
| Low income | Ceiling ≤ $35 and Track B |
| Counted repayment | A repayment that is allowed to raise the limit |
| Limit Spin | A wheel that decides the raise for low-income borrowers |

## 2. LIVE: how the limit grows

```
on loan fully repaid:
  if loan.amount < borrower.limit_at_funding:   no raise          # must borrow the full limit
  if credit_progression_paused:                 no raise
  ceiling = limit_ceiling(borrower)             # see section 3
  if ceiling lookup fails:                      HOLD the raise + alert the team (never guess)

  if low_income and loan.funded_at >= 2026-11-28 00:00 BKK:
      counted = true                            # pay anytime
      raise   = LimitSpin()                     # section 4, minimum +$2
      if paid before funded_at + 3 days:        the spin waits; limit goes up on day 3 (cron unlock-limit-spins)
  else:
      counted = paid in the 2nd half of the loan     # loans funded from 2026-11-27 00:00 BKK
                (loans funded before that: counted if held 48h+)
      raise   = next step on the borrower's track:
                Track A: 15 → 20 → 40 → 60 → 80 → 100 → 120 → 140
                Track B: +$10 each time (15, 25, 35, 45 … top 135)
                (a Track B loan funded at an old limit before 2026-11-14 10:00 BKK gets the old step once, e.g. 20 → 40)

  new_limit = min(current + raise, ceiling, 135)
  never lower the limit
  paying late does NOT block a raise (existing rule)
```

Early payment is never blocked. It just doesn't count for a raise unless the borrower is low income.

## 3. LIVE: income ceilings (`app_private.limit_ceiling`)

The first source that applies wins:

| Source | Ceiling |
|---|---|
| A team row in `borrower_limit_ceilings` (admin page `/admin/user/:id`, "Ladder" row, $15–140) | That amount |
| Approved proof of income, dated within 90 days: ₱23k+/month | $140 |
| Approved proof: ₱12k–23k/month | $60 |
| Approved proof: under ₱12k/month | $35 |
| Sign-up answer: no income, or under $200/month | $35 |
| Sign-up answer: anything else | $60 |

- A self-reported income never unlocks more than $60.
- A ceiling never lowers a limit the borrower already has. They just stop growing.
- A proof's monthly figure = payslip net pay ÷ months covered, else the first regular deposit, else the money in.

## 4. LIVE: the games

### Limit Spin (low income only, loans funded from 2026-11-28)
- The server draws the result. The wheel in the app only shows it.
- Odds: +$2 25%, +$3 60%, +$4 10%, +$5 5% (about +$3 on average). Always capped at the ceiling.
- One spin per loan. Table `limit_boost_spins` (`unlocks_at`, `applied_at`, `waited`, `bonus`).
- "Try again" slices on the wheel are a free re-spin. The result never changes and the borrower never loses.
- Paid before day 3: the home screen shows "Your spin unlocks <date>". On day 3 a cron raises the limit (08:00–21:00 Manila) and a message says "your spin is ready 🎡" (no amount).

### Shark Chomp (`moodeng.app/chomp`, game while waiting for the call)
- +1 pandesal point per level, at most 3 a day (approved borrowers only).
- Level 3 while a Limit Spin is waiting: +$1 added to that spin, once per spin. With no waiting spin, the +$1 is saved (`limit_spin_bonus_bank`) for the next spin.
- Level 3 also gives a Moo-Spin ticket (`spin_tickets`, source `game`).

### Moo-Spin (voucher wheel, team mode)
- Settings in `telegram_bot_settings.spin_wheel`. Prizes are vouchers (being removed, see section 5).

## 5. LIVE now, BEING REMOVED: vouchers

Today a ₱50 food voucher is given for:
- the first on-time repayment
- reaching a new tier
- 3 and 5 on-time repays in a row (streak rewards, `repayReward.ts` / `voucherClaims.ts`)
- Moo-Spin prizes

They're sent through Bitrefill, Giftaway or Xoxoday links (`voucher_claims`, `voucher_codes`), with Messenger reminders for unclaimed ones (`voucher_messenger_nudges`). Typing "REWARD" to the Facebook Page replies with the borrower's streak and next voucher.

**Decision (George, 2026-11-28):** remove vouchers and give small limit wins instead. Reasons: they're complex, not every voucher works everywhere, and borrowers don't care about them but do care about their limit. Until the change ships, don't promote vouchers to new borrowers.

## 6. PROPOSED (George, 2026-11-28): not built

```
reject if age < 22                          # age from kyc_identities.date_of_birth
                                            # (research suggests: slow ladder instead of reject)
ask rent cost (pesos)                       # use only to LOWER a limit

monthly income (PHP)   start   step        cap / growth
< 10k (not students)   $10     +$2 / month  ?            # research suggests keep $15 start
10k – 15k              $15     +$5          ?  ($5 total cap when paying early)
15k – 20k              $15     +$10         $45
20k – 25k              $15     +$10         $60
> 25k                  $15     +$10         $80          # research suggests: proof required

game:
  under 15k: paying early → spin +$1/+$2 → then Shark Chomp for pandesal points; dollar gains capped at $5
  under 10k: same, but loses more often, capped at $2 ("try again next time")
             # research suggests: same odds for everyone, add a MONTHLY dollar cap;
             # once the cap is reached, the spin pays pandesal points and shows when the next boost opens
vouchers → replaced by small limit wins (+$1 to +$2) inside the ceiling and the monthly cap
```

Still open: the cap for ₱10–15k; whether the +$2 a month is automatic or needs an on-time repay; what "not students" means; whether the $5 cap is per month or total; what happens to current borrowers under 22.

## 7. Facts from the data (2026-11-28, small samples)

- 58 borrowers, 102 funded loans (refunded loans left out), 1 overdue ($15 first loan, 4 days), 3 paid late (all first loans).
- 13 borrowers ever paid a loan back within 7 days. None has ever been late or unpaid. 8 of the 13 earn under $400 a month. Early paying = a small win, not fraud.
- Every loan of $35+ that has come due was repaid. The risk so far is in first loans.
- Messenger (about 2,150 messages, 213 people): 33 messages about the limit (11 people), 2 about vouchers (both confused), about 1 about games.
- Vouchers: 22 sent, only 4 people tapped "I got it".

## 8. Answers for common borrower questions (LIVE rules)

| Question | Answer |
|---|---|
| "I repaid, why is my limit still $15?" | Check: was it a full-limit loan? Was it paid in the 2nd half (or, for low income, has the spin unlocked yet)? Is the borrower at their ceiling? Explain kindly with their real dates. Point to the Dashboard "Next loan" card |
| "If I pay now, will my limit go up?" | Give the date it starts counting. For low income: "You can pay anytime. Your spin unlocks on <day 3 date>." Never say early payment is bad |
| "Why did my limit go down?" | The automatic rules (repaying, ceilings, spins) never lower a limit. Only the team can: fast-repay resets (logged as `credit_limit_reset_fast_repay`, many on 2026-11-18) or a manual level change. Don't guess why: send it to the team |
| "Can I get a higher limit now?" | Only through repaying full-limit loans or approved proof of income (`/documents`). The team can set a ceiling by hand, but the bot can't promise one |
| "Where is my voucher?" | Vouchers are being phased out. Pass pending claims to the team (`voucher_claims` where status = 'pending') |
