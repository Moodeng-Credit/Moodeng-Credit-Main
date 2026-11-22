# Income questions, ladder, and spin: decisions (2026-11-29)

Owner: George. Design by Claude (Fable); built by Opus subagents from this file.
Status: NOT committed, NOT deployed. Nothing here is live unless a section says so.

This file records decisions made in conversation on 2026-11-28/29 so build work has one source.
When the code and this file disagree, ask before changing either.

## 0. Standing rules

- Grow limits as slowly as possible. When there is a choice, take the stricter one.
- AI-read evidence can raise someone to the $60 band at most and never lowers anyone. Higher bands need a person.
- Borrowers who joined before 2026-09-01 are exceptions: do not prompt, recategorise or chase them.
- A borrower only ever sees their own rule. Never show or imply that others get different questions, limits or rules. No rule-specific advice while their ceiling is unknown.
- Borrower copy: very few plain words, one main purple button per screen, gold only for rewards. English and Filipino.
- The hippo is Moodeng and she is "she". She is never drawn as the borrower. The borrower is shown as their phone with the Moodeng app. Never the word "wallet"; say "your Moodeng app".
- Art: the app's own hippo, no teeth, generated with Gemini from the app's reference images.
- Nothing is rejected automatically except "no income". Everything else is a flag (team sees it) or a hold (a person decides). Holds happen only at the END of the questions and give the borrower no reason.
- No real borrower data in the repo, commits, tests or outputs.
- Model split: Fable designs and writes specs; Opus implements; Sonnet does small mechanical jobs. Few subagents at once; one coder per set of files.

## 1. The ladder (replaces the ₱12k / ₱23k bands and the $35 / $60 / $140 ceilings)

| Monthly income | Start | Growth | Cap | Timing rule |
|---|---|---|---|---|
| Under ₱10,000 | $10 | +$2 a month at most; early repayments spin for +$1 | $25 | Pay any time |
| ₱10,000–15,000 | $15 | +$5 a month at most; early repayments spin for +$1 (usually) or +$2 | $35 | Pay any time |
| ₱15,000–20,000 | $15 | +$10 | $45 | Pay in the 2nd half |
| ₱20,000–25,000 | $15 | +$10 | $60 | Pay in the 2nd half |
| ₱25,000 and up | $15 | +$10 | $80 | Pay in the 2nd half |

- Students with no income of their own are not eligible (see 3.4).
- Nobody's current limit is ever cut. Someone above their new cap keeps their limit and stops growing.
- $10 is below today's hard floor of $15 everywhere; the floor must become $10 (this also unblocks Indonesia's $5–10 loans, which can never grow today). Default for a missing limit stays $15.
- The $140 ceiling is retired; the top is $80. (Today's code caps at $135 while the top ceiling says $140.)
- Decided 2026-11-29 (George): BOTH lower groups grow by a spin, and the spin is there to placate, not to add growth. The real growth is a MONTHLY BUDGET: +$5 a month for ₱10–15k, +$2 a month for under ₱10k. George: "+1 usually, +2 sometimes, ceiling of +5 per month since that means they are just constantly repaying early, so if they hadn't they would have gotten the +5 anyway… it's just to placate them."
  - A full-limit loan repaid in its second half (the normal "counts" moment) wins the whole budget still unused in the last 30 days: up to +$5 (₱10–15k) or +$2 (under ₱10k). Shown as the wheel landing on its top slice.
  - Repaid earlier: a small spin. ₱10–15k: +$1 usually (about 3 in 4), +$2 sometimes. Under ₱10k: +$1.
  - Total raises in any rolling 30 days never pass the budget, Shark Chomp's +$1 included. Budget used up → no spin for that repayment.
  - Assumptions George has not yet confirmed: the second-half repayment gets the whole budget at once; the under-₱10k group mirrors the rule at +$2 a month.
  - This replaces today's live spin (+$2 to +$5 per repaid loan, 3 days apart), which let a fast borrow-and-repay borrower gain far more than $5 a month.
- Proof stops counting after 90 days (existing rule). Decision pending from George: recommended that a change of group only takes effect on the borrower's NEXT loan, never mid-loan.

### 1b. Decisions after the first ladder build (George, 2026-11-29)

- September 2026 joiners are NOT a special case: they give their income like everyone else and are placed in the right group, and in the step groups they grow by plain +$10 (no old $20 jumps). One named long-standing borrower stays an individual exception, handled with a team-set top, not with a rule.
- The monthly budget applies from day one: a spin earned under the old rules (loan funded before the switch date) is also cut so the rolling 30-day total never passes the budget. No first-month overshoot.
- Bots and AI prompts must not state a first-loan amount unless the person's group is known. Known → say their own amount. Unknown → no number ("your first loan is small").
- Deploy in one sitting at a quiet hour: database change, then server functions, then re-run any growth held in between.

### 1c. Fix round 2026-11-29 (built in worktree `wt-spin-ready`, not committed, not deployed)

- Budget from day one: "used this month" counts every raise (spins, +$10 steps, game wins) in a closed 30-day window, whatever group it was earned in. From the switch, a step or an old-rules spin for someone in the two lower groups is cut to what is left; an old-rules spin with nothing left waits for the month to have room (it is not lost).
- Above the new top = frozen at the limit they have (the old tops 35 / 60 / 140 are not kept). Only a real loan from before the switch counts (not refunded, not a test). Pre-September joiners untouched. A team-set top wins over everything.
- Plain +$10 for everyone who joined from 2026-09-01; the database refuses a bigger step. Pre-September joiners keep the old steps.
- The database decides early vs second half itself and checks the loan (paid, not refunded, a full-limit loan).
- Deploy window: a loan repaid before the new functions took over cannot be grown again unless a person allows it with a note; a one-off backfill marks the raises the old code made in between. Exact order: DEPLOY_NOTES at the top of `20261129100000_ladder_five_groups.sql`.
- Stuck spins: one team message per run, sent again hourly until Discord accepted it.
- Every limit reads as at most $135 everywhere (the request gate read $140).
- Game lucky try (6c, 6d) built in `20261129110000_game_lucky_try.sql`; the Shark +$1 on a spin is gone. Pandesal bonus thresholds: 10 / 20 / 30 / 50 / 80 points = +1 … +5, game-earned points not counted.
- Lender reporting: $10–14.99 loans now count as real loans and link to the lender's credit facility (George, 2026-11-29: count them). Only loans under $10 outside Indonesia are still skipped as tests.
- The game no longer gives Pandesal (6d).
- Fix round 2 (same day, after the second review): the database also decides the timing of a +$10 step and checks the borrower is verified; "functions deployed at" is set only by hand, and until then the new functions hold every repayment instead of raising; raises the old code made before the change are inferred and counted in the first month; a team top without a named group keeps the borrower's own group; a step is +$10 from the limit they have; the admin +1 goes through the database and counts as used; lucky tries are at least 6 hours apart and use the shared overdue rule.

## 2. What counts as income evidence (built, branch `income-evidence-rule`, to be re-based on the new bands)

Order: team override → team-approved document → AI-read evidence → sign-up answer.
- AI-read evidence = the latest pre-screening payslip (AI income score 9–10, clean read, pre-screening graded good) or an uploaded payslip with a green AI check (score ≥ 85, no flags).
- Payslips only. Bank statements, GCash/Maya history and remittances go to the team.
- Half-month payslips are doubled only when the dates clearly show 13–16 days. Unknown period = counted as is.
- Two payslips that disagree: the lower one counts.
- The team's "review for a higher band" list only shows someone after at least one fully repaid loan, and marks income above ₱100,000 as "needs a human look".

## 3. Income questions (prototype: https://claude.ai/artifact/Q6VPdpuTq2diHWitNwhiTj)

Data behind it: 90% finish today's 12-minute pre-screening; 21 of 21 answered follow-ups. Of 23 call rejections in November, about 19 were over income or debts. So: keep every question; the costly outcome is a failed call, not a long form.

### 3.1 Questions, in order (each one tap where possible)
1. What do you do for money? job / sell or freelance / money from family / student / nothing right now
2. (job) When is your payday? · How much do you work? + days a week
3. How much comes in each month? under ₱10k / 10–15k / 15–20k / 20–25k / 25k+
4. (under ₱20k) Any other money coming in? from what, about how much
5. Show one payslip (non-job: "Show money coming in")
6. (under ₱15k) Rent · Bills ("No bills" → "Who pays the bills where you live?") · Is any bill late? (No / Yes, under 2 months / Yes, more than 2 months, + how much) 
7. (everyone) Do you owe money to anyone? who, how much a month, any payment late. Lending app → how much still owed in total, and why not borrow there again
8. (under ₱15k) Show one bill
9. (under ₱10k) Show your last 30 days in GCash → if betting is seen: "Some payments look like betting. About how much a month?" (sub: "No wrong answer.") and "Has it ever made you miss a bill?"
10. (under ₱10k) Who do you support?
11. (everyone) What is this loan for? · How will you pay it back?
12. (under ₱15k, or anyone with a lending app) If we can't lend this time, what will you do?

These cover the ten questions the call team asks today. Credit score is deliberately not asked.

### 3.2 Dynamic rules
- If the payslip shows a lower band than they said, they quietly continue with the questions for what the payslip shows. Nothing is said.
- "Left over" = income shown − rent − bills − monthly debt payments. Side income is recorded but not counted (unproven).
- Start screen says "A few minutes. Have a payslip ready." (no false "3 minutes").

### 3.3 Holds (a person decides) and flags
Holds: a bill more than 2 months late · nothing left after rent, bills and debts · betting above a fifth of income or "often" missed a bill · loan for a family member's health · "Not sure yet" how they will pay back · loan to pay another loan while late with a lending app · a document that cannot be read.
Flags only: mismatch between said and shown income · late debt on its own · half-month payslip · loan to pay another loan · would borrow from another app as backup · answers that disagree · says side income will repay but named none.

### 3.4 Money from family (split)
Ask: who sends it (children / partner / parents / other relatives), how often, when it usually arrives. Proof: 2–3 months of GCash or remittance history with the sender's name.
- Children or partner, regular, shown in the history → lowest group ($10, +$2, cap $25). A person approves these for now (switch `REMITTANCE_AUTO`), due date set a few days after the money usually arrives.
- Children or partner but irregular, or other relatives → a person checks.
- From parents (an allowance), or occasional help → "Not yet".

### 3.5 "Not yet" (student, no income, allowance)
Kind message, plus "Want to earn with Moodeng?" → the invite/earn page. No money amounts on that screen. To verify in the build: that someone who is not an approved borrower can actually hold an invite code.

### 3.6 The card map (how answers attach cards)

Build rule: the flow is DATA, not code. One list of cards, each with an id, a "show when" condition over the answers so far, and its options. After every answer the app recomputes the list from the top and shows the first unanswered card. Going Back and changing an answer therefore re-routes with no special cases. Holds and the final group are computed by one pure function at the end. The same list and function run on the server (it never trusts the phone's result) and drive the admin page.

Names used below: `work` (job / sells / family / student / nothing), `band` (b1 under ₱10k … b5 ₱25k+), `shown` = the band of the amount the AI read from the proof (falls back to `band` until a proof is read), `tier` = the lower of `band` and `shown`.

| # | Card | Show when | Leads to |
|---|---|---|---|
| 1 | work | always | student / nothing → END: not yet |
| 2 | famwho | work = family | parents → END: not yet |
| 3 | famoften | work = family | other relatives + "it changes" → END: not yet |
| 4 | famwhen | work = family | |
| 5 | payday | work = job | |
| 6 | worktime (+ days a week) | work = job | |
| 7 | band | always | |
| 8 | side income (+ from what, how much) | band is b1–b3 | |
| 9 | proof: payslip (job) / money coming in (sells) / history with sender's name (family) | always | sets `shown`; may lower `tier`; family: betting check runs here |
| 10 | rent | tier is b1–b2 | |
| 11 | bills | tier is b1–b2 | "No bills" → card 12 |
| 12 | who pays the bills | bills = none | |
| 13 | late bills (+ how much) | tier is b1–b2 | |
| 14 | debts (+ who, monthly, late?) | always | lending app picked → card 15 |
| 15 | lending app: total owed, why not borrow there again | debts include a lending app | "I'm late with them" marks the debt late |
| 16 | bill photo | tier is b1–b2 | |
| 17 | GCash last 30 days | tier is b1 and work ≠ family | betting seen → cards 18–19 |
| 18 | betting: how much a month | betting seen (card 17, or card 9 for family) | |
| 19 | betting: ever missed a bill | betting seen | |
| 20 | who do you support | tier is b1 | |
| 21 | loan purpose (+ health: for who; other: what) | always | |
| 22 | payback | always | family: "When my family sends money" replaces "From my next payday" |
| 23 | backup plan | tier is b1–b2, or debts include a lending app | |
| END | result / a person will check / not yet | computed | see 3.3, 3.4 |

Result at END: any hold reason → "a person will check" (no reason shown). Otherwise the group for `tier` from section 1. Family money: the lowest group, held for a person while `REMITTANCE_AUTO` is off.

Why `tier` is the LOWER of said and shown: evidence only ever moves someone to more questions and a smaller start, never to fewer questions and a bigger one. Someone who says ₱8k but shows ₱22k still answers the short route for what they said until a person or a later proof raises them (grow slowly).

Saved per applicant: every answer with its card id, each upload with the AI read (type, amount, period, confidence, warnings), `band`, `shown`, `tier`, flags, hold reasons, the group, and the "for the call" lines. Nothing computed on the phone is trusted.

How it attaches to cards that already exist:
- Pre-screening already has videos, an income upload and AI follow-up questions. These cards extend that flow; an answer already given there (job, income upload) is reused, not asked twice. The exact overlap comes from the pre-screening map (pending).
- The proof upload is the same `income_documents` upload and AI read used today.
- The lessons (how your loan works, when to pay, how to pay back) come after these questions and before the call. "When to pay" shows the version for the borrower's group: pay-any-time for the two lowest groups, second half for the rest.
- After the first loan: the dashboard's next-loan card, the spin (lowest group), the "+$5 limit grew" card (second group) and the +$10 step (others) all read the same group.
- "Show your income" prompts (dashboard and loan request) are the way an existing borrower enters these same cards later.

## 4. Admin "Income check" (prototype: https://claude.ai/artifact/QWcPn9fQoVcqbQReue6xHj)

Queue (needs-a-person first) and an applicant page: one-sentence verdict; "For the call · say this back" lines built from the answers (disagreements first, then debts, rent and bills, payday); three numbers (money in; rent, bills and debts; left over); why they landed there; each document with the AI read and a "Looks wrong" correction; all answers; betting section; AI story check; one main button that says what it confirms, plus different group / ask one more thing / not now; history; a notice when a correction changes the group.
The answers should also feed the existing call sheet brief.
Still to add to the prototype's data: payday, work pattern, side income, lending-app follow-ups, loan purpose, payback, backup, the family-money answers.

## 5. Limit Spin hardening (built; worktree `wt-spin-ready`, branch `limit-spin-ready`)

- One loan can grow a limit only once: marker table `loan_progressions`; marking the loan, saving the spin and raising the limit happen in one database function `apply_loan_progression`.
- Spins open at least 72 hours apart; one definition (`app_private.next_spin_open_at`).
- The loan remembers the limit at REQUEST (`loans.limit_when_requested`, insert trigger).
- Paused growth: respected, team alerted each time, admin can pause/unpause with a note (button built).
- Not approved: no +$10 step (alert); a spin is saved waiting.
- At unlock: refunded loan → cancelled; one spin per borrower per run.
- Admin +1 level stops at the ceiling. Spin message only for the spin's own raise.
- Before deploy: rolled-back test of the loans trigger against the live schema; migration first, then functions.
- Screens: wheel and text agree; top = own ceiling; no spin wording where no spin can be earned; Manila time; honest waiting text; no advice while the ceiling is unknown; sample-data mode off on the live dashboard.

## 6. Other pieces built in this round (all uncommitted)

- Lessons before the call (how your loan works, when to pay — standard and low-income versions, how to pay back): team-only preview route `/admin/lessons-preview` (branch `lessons-preview`). Lessons cannot be skipped.
- "Show your income" prompts: light dashboard card, stronger step before a loan request (skippable; one switch makes it required). Philippines only, not for pre-September joiners, not for overdue borrowers (branch `income-evidence-ask`).
- Shark Chomp +$1 must be earned by real play (server-side game session) — in progress (branch `chomp-bonus-proof`).
- Art for the result, "a person will check" and "not yet" screens: scratchpad `intake-art/final/`.

## 6b. Later: "Which loan?" card and the early-repayment fee discount (designs in progress, not built)

- "Which loan?" (after the first loan, before the amount): "Grow my limit" (full limit; small tag "Credit-building") or "A smaller loan" (limit stays; tag "Trust-building"). Slide-to-choose with a two-tap fallback; wording follows the borrower's own group.
- Do NOT warn borrowers about fees when they re-borrow. George, 2026-11-29: "just let them repay early if they want, it's their victory."
- Fee discount for early repayers (George's idea): the fee shows "$2", a Moodeng angel's arrow turns it into "$1", with a tilted "−$1 for paying early" tag. Behind it: the loan stays a normal 10% loan in every record; the borrower pays the discounted amount; a Moodeng rewards wallet pays the difference to the same place the repayment goes (BitRepo, vault or lender), so the lender still receives the full 10%. Needs a per-borrower credit ledger. Proposed rules, not yet confirmed: credit comes only from fees paid above one month's worth in any 30 days; never more than half the next fee; expires after 60 days; a monthly ceiling on what Moodeng covers and a low-balance alert. To be built on Fable after the ladder, since it changes the repayment path.

## 7. Not decided / owner's call

- Proof expiry: apply a change of group only on the next loan (recommended).
- Whether remittance borrowers become automatic after the first weeks.
- Which holds become automatic rejections once there is data.
- "No fees" FAQ wording versus the lender platform-fee line on the request board.
- Real-phone and Facebook in-app browser testing; Filipino wording check by a native speaker.

## 6c. Game lucky try: +$1 limit (George, 2026-11-29)

Purpose: "skin in the game". Games (Shark Chomp first, others later) give a small real chance at a limit raise, and the chance grows the more the person keeps coming back. Engagement is "the rule".

- Trigger: clear level 3 of Shark Chomp in a server-checked play session (`chomp_sessions`) → one lucky try. At most one try per Manila day.
- Odds grow with engagement. Engagement = distinct Manila days in the last 30 with a server-checked game session. Chance = 5% + 1% per such day, capped at 25%. Drawn on the server; the client never sees or sends the odds.
- Prize: +$1 on the limit. At most 2 wins per rolling 30 days.
- Monthly cap is SOFT for this prize: for the two lower groups (budget $2 / $5 per 30 days) a game win may take the month up to $2 over the budget. Spins and repay growth still stop at the budget; only the game win may overshoot.
- Never past the group's top. At the top the try still plays but the prize is banked as a boost (same as spins at the top).
- Upper groups: the $1 is on top of the normal +$10 step, same 2-per-30-days limit.
- Eligibility: approved borrower, no overdue loan, growth not paused (`admin_set_progression_paused`), not a pre-September-2026 exception.
- Borrower wording: never show the percentage. Show "Play more days, better luck" and a simple luck meter (3 levels). Never say groups differ.
- Records: one row per try (user, day, engagement days, chance used, won, applied amount) so the team can audit; admin user page shows wins.
- Replaces the earlier decision to hide the Shark bonus button in budget mode.

## 3.7 Lending-app card: richer applicants get a different card (George, 2026-11-29)

Call sheets show better-off applicants often use several lending apps simply to have options, not because they are in trouble. So:
- Income answer ₱20,000+ (g4, g5): card title "Other lending apps". Still asks how much is owed in total. Second question becomes "Why add Moodeng?" with options: I like having options / Lower interest here / My limit there is used up / They said no / I'm late with them / I'd rather not. "I like having options" and "Lower interest here" are neutral: no flag, no hold. "They said no" and "I'm late with them" flag exactly as today.
- Under ₱20,000: card unchanged ("Why not borrow from them again?"), flags unchanged.
- Team view shows which version was asked.
- Threshold ₱20,000 is Claude's pick; George said only "the richer ones".
- All income cards must be cross-checked against the call team's question list (section 3) so the app asks what the call asks.

## 6d. What Pandesal points are for (George, 2026-11-29: "we need to fix that")

One sentence everywhere (cards, reminders, bot, feedback): "Pay on time, earn Pandesal, get luckier."
- Pandesal stays a repayment reputation score: earned only by on-time repayments, lost by late ones. It is never spent, never bought, and never earned from games or check-ins (lenders read it as a risk signal).
- New use: Pandesal raises the luck meter for the game lucky try (6c). Chance = 5% + 1% per game day in the last 30 (max +15) + a Pandesal bonus of up to +5%, total cap 25%. The Pandesal bonus comes from the borrower's real points using the existing points function; thresholds to be set by the builder from how points are actually awarded and reported back.
- Existing uses stay: lender risk signal, food vouchers at repayment milestones.
- The luck meter (3 levels) shows two visible inputs: "days you played" and "Pandesal". No percentages.
- Support bot knowledge and reminder texts must say the same sentence; remove "linked to your wallet" wording (never say wallet).

## 6e. Fast repayers: recognise them automatically and give them something to do (George, 2026-11-29)

Who: income group is fine, no flags, nothing overdue, but they repay very fast and ask again at once. They like being engaged. Never warn, never reject, never mention fees (repaying early is "their victory").

Detection (server, at repayment and at the next request), any one of:
- repaid before one third of the loan term had passed AND a new request within 24 hours; or
- two loans repaid before their second half inside 30 days.
Stored as `fast_repayer_since` on the user (cleared after one loan held into its second half).

What the system does by itself:
1. Next limit moves by a small step only: last repaid amount + $2 (e.g. $25 → $27), inside the monthly cap for g1/g2; for g3+ the +$2 replaces nothing, the normal +$10 still needs a loan held into the second half. Never past the top. If their stored limit is already higher (old rules), the offer card still proposes the small step first and the request form defaults to it; it does not block the higher amount unless the team sets a top.
2. "While you wait" hub appears on the dashboard right after an early repayment and stays during the next loan: Feed Moodeng (daily tap, streak), Shark Chomp lucky try (6c), Halfway spin, Money lesson of the week (3 questions), Repay jar, Invite a friend, Streak board (days in a row, never loan size).
3. Halfway spin: when the loan reaches its second half and is still unpaid, one spin opens (same clock as `loan_reward_from_at`). Daily taps before that make the best slice bigger. Prizes: luck, vouchers tickets, or +$1 inside the caps. Repaying before halfway forfeits nothing they had, it simply never opens.
4. One Messenger message after the early repayment (inside the 24h window): "Paid! While you wait, Moodeng has things to do" with a link to the hub.
5. Team: "Fast repayer" tag on the admin user page; one Telegram line the first time, no action required.

Rules: everything rewards time and showing up, never speed. Nothing is bought with money or Pandesal. All limit effects stay inside 6c caps and the monthly budget. Borrowers are never told they were tagged.

Status: designed, not built. Build order: after the ladder fix round lands (same functions). Daily tap, halfway spin, repay jar, streak board and the hub are new screens → Fable design, then Opus build.

## 6f. Pace engine: automatic limits for over-eager repayers (George, 2026-11-29). Supersedes points 1–3 of 6e.

Goal: stop people getting into more debt too fast, with no person telling them anything. The system recognises enthusiasm, holds their usable limit near their last loan, and lets them EARN a slightly higher limit by doing something ("I did something, now I request a bit more, I'm happy"). A different experience each time, available every 2–3 days.

### Pace level (recomputed at each repayment and each request; rules live in one settings row so they can be tuned without a deploy)
Inputs, last 30 days: number of loans repaid before their second half; hours from repayment to next request; days since last quest.
- Level 0 (normal): nothing changes.
- Level 1: one early repayment + re-request within 24h.
- Level 2: two early repayments in 30 days.
- Level 3: three or more in 30 days.
Level drops by one for each loan held into its second half. Legacy pre-September borrowers and team-set tops are untouched.

### Usable limit ("paced limit")
For level ≥1 the amount they may request = min(stored limit, last repaid loan amount + earned bumps). The stored limit (`users.cs`) is NOT lowered; the request trigger enforces the paced limit and the app shows the paced limit as "your limit". Example: stored $35, last loan $25 → she sees $25 and a quest; after it $27.

### Quests (the "do something" with an outcome)
- One quest per cooldown: level 1 = 48h, level 2 = 72h, level 3 = 72h.
- Outcome on completion: level 1 +$2, level 2 +$1, level 3 +$0 limit (luck + voucher ticket only; limit moves again after a loan held into its second half).
- Bumps never exceed stored limit, group top, or (g1/g2) the monthly budget; they count as budget used.
- Quests rotate so the same one is never offered twice in a row: Shark Chomp level 3 · money quiz (3 questions) · "it must be Base" game · repay plan (pick the payday you will repay on) · Feed Moodeng 3-day streak. v1 ships with the first two; the rest slot into the same table.
- Completion is server-checked (play session / quiz answers checked on the server). Result card: "You earned +$2. Your limit is now $27." with one button "Request $27".
- No warnings, no fee talk, never told they were tagged or slowed. Wording is always "earn more", never "you are limited".

### Team
Admin user page shows pace level, paced limit, quests done. One Telegram line when someone first reaches level 2. Kill switch `pace_engine` off/test/all.

## 6g. Who is paid for invites (George, 2026-11-29) — overrides the earlier "Not yet, but earn with us" promise

Only people who are verified or who have repaid a loan get paid to refer. Code today (paid only after repaying a loan of your own, nothing overdue) stays as is. Consequences:
- The "Not yet" screen must NOT promise money for invites. Replace "earn with us" with: come back when you have your own income (one tap "Remind me"), plus the free money lessons. No invite code is pushed there.
- The Earn card is shown only to people who can actually be paid.
- Open: whether "verified but not yet repaid" should also be paid (George said "verified, or repay"); code currently requires a repaid loan. Not changed until he confirms.

## 6h. Base network games: redo the three interactions (George, 2026-11-29, after seeing v2)

The published v2 fell back to "tap" and feels flat. Wanted:
- Jeep game (cash out): a real pinball table. Flippers, launcher, bumpers; three lanes at the top marked BASE / WORLDCHAIN / POLYGON. Get the coin into the BASE lane twice; wrong lane = "money lost" and the ball returns. Lanes shuffle between balls.
- Sign game (before you pay back): signs fall or sit on a shelf; the player pushes/flicks the BASE sign with a finger into a BIG basket Moodeng holds (basket at least twice the current size). Wrong sign in the basket bounces out.
- Loan application card ("drag the coin onto the jeep" is lame): replace with something with more play, e.g. board the right jeep: hold to charge and release to toss the coin through the BASE jeep's window as the jeeps drive past; or a slide-to-steer the coin down a road with three exits. One short round, then "I understand".
- Keep: quiet sound, GCrypto first, the consequence line, accessibility fallback (a tap route must still exist but is not the default presentation), reduced motion.
- Fable designs the mechanics and feel; Opus builds and tests.

## 6i. Fewer manual approvals + early-repay check-in (George, 2026-11-29) — ideas, not yet decided
- Repeat loan auto-approve: same or smaller amount than the last loan repaid on time, nothing overdue, no new flags, inside paced limit → fund queue without a person.
- Paced small steps (6f) approve themselves; only a jump above the last amount or a new reason category goes to a person.
- "Why now?" card on a re-request within 48h of repaying: pick a reason (salary delayed / emergency / business stock / bills / just want to keep building) + one optional line + optional photo; stored and shown on the team card. Reasons that suggest borrowing to repay raise a flag, never a rejection by themselves.
- Check-in message on Messenger/WhatsApp when someone repays very early twice: "Is everything okay? Anything we can help with?" with quick replies; reply is saved to the account and shown to the team. Must respect the 24h Messenger window (send right after the repayment) or use an approved template.
- One named long-standing fast repayer is to be moved to the lower bracket (spin, small steps) by hand AFTER another session's PRs are merged; not recorded by name here.

## 6j. Constant re-borrowers move to the spin bracket automatically (George, 2026-11-29)

No hand-moving. When someone keeps repaying early and asking again (pace level 2 or higher), the system itself switches their growth rule to the lower bracket's: pay any time, spin after each repayment, at most $5 of growth per rolling 30 days, small quest steps (6f). Their income group and top do not change, and their stored limit is not lowered. They return to the normal +$10 step rule automatically when their pace level is back to 0 (loans held into the second half). Team can still pin someone either way by hand. Borrowers are never told they were moved. To build after the pace-engine review, by the Fable builder (credit logic).

## 6k. Fee discount with a reserve top-up (George, 2026-11-29: "we need to build that")

What the borrower sees: on "Check your loan" the fee $2 is knocked to $1 by the angel, tag "−$1 for paying early". They repay the smaller total.
What the lender sees: nothing changes. The loan stays at the full fee in every record and the lender (or the BitRepo vault) receives the full amount.
Where the difference comes from: a Moodeng reserve on Base. At repayment the system sends the discount amount from the reserve to the same destination the borrower pays (lender wallet or vault), so the loan closes in full on-chain and in the database.

Rules (Claude's proposal unless marked):
- Earned by repaying a loan on time before its due date (one discount per rolling 30 days, expires after 60 days unused). Shown as the Early Payer medal.
- Never free money (George): a borrower's lifetime discounts can never exceed the fees that borrower has already paid. Proposed cap: at most half of the fees they have paid so far, and at most half of the fee on the loan it is used on.
- One discount per loan, fixed $1 to start.
- Not for borrowers with anything overdue; not stackable with other credits.
- Records: a ledger row when earned, when attached to a loan, and when the top-up is sent (tx hash). Loan totals, lender reports and BitRepo reporting stay at the full fee. The repayment check accepts borrower payment + confirmed top-up = total.
- Reserve safety: per top-up max $2, daily cap $20, low-balance alert to the team, automatic stop when the reserve is empty (loan then shows the normal fee before they request, never after). Switch fee_discount off|test|on, default off.
- Open decisions for George: (a) which server-held wallet holds the reserve: reuse the existing gas wallet that already sends from the server, or a new dedicated one; (b) whether "fees they paid" means all fees or only fees that came to Moodeng itself.
- Build: Fable (money + credit logic), after the pace-engine review round. Cards already designed (cards v2, C1 and F1).

## 3.8 Big numbers must be proven; "that doesn't add up" card (George, 2026-11-29)

Case: says ₱40,000 a month from a business, bank statement shows about ₱11,773. Often sales are confused with what they keep.
- Sellers / business / freelance are asked two numbers, not one: "About how much comes in from sales each month?" then "After costs, about how much is left for you?" Only the second is income. Help line: "Sales are not the same as what you keep."
- After the proof is read, if what they said is more than 1.5× what the proof shows (or the proof shows nothing usable), show ONE card in the flow, kind tone: "Your proof shows about ₱X. You told us ₱Y. Help us understand." Options: "The proof is right" (use ₱X, no flag) / "That was sales, not what I keep" (ask the kept amount, use the lower) / "I get the rest in cash" (flag, counts as unproven) / "It's in another account" (add one more proof now; re-read; card can appear once more, then moves on).
- Rule everywhere: unproven income never raises a group or a limit. The group follows the proven figure (lower of said and shown). Said ≥ 2× shown after the card = no auto ✅, a person decides; team card shows said, shown, their answer.
- The AI reader (DeepSeek) writes the plain sentence for the team and for the Messenger follow-up ("You said ₱40,000 but the statement shows ₱11,773; which other account or app receives the rest?") and must ask for a specific document, not an open question.
- Never accuse; never say "lying". Wording stays "help us understand".

## 6l. How often the Base lessons show (George, 2026-11-29)
- Lesson + 3-question check: first time only.
- Coin-toss game in the loan application: first loan only.
- Push-into-basket game before paying back: first repayment only.
- Pinball before cashing out: first cash-out only.
- Returning borrowers: only a one-tap "Base only" reminder at repay; at cash-out keep the existing single tick box ("I chose Base") and nothing else. No games, no quiz, nothing in the loan application.
- A wrong pick in the cash-out check brings the game back once on the next cash-out.
- Games stay replayable from a "Play" place for fun/luck, never forced again.
- "First time" is stored per account on the server (not per device).

## 6l (final, replaces the list above). Three Base lessons for first-timers (George confirmed 2026-11-29)
1. Lesson + 3-question check, once. 2. Pinball before the first cash-out. 3. Push-into-basket before the first repayment.
The coin-toss game is NOT in the loan application; it is a play-for-fun game only. Returning borrowers: one-tap "Base only" reminder at repay, single tick box at cash-out, nothing else. Wrong pick in the cash-out check brings the pinball back once. "First time" is stored per account on the server.

## 6k (update, George 2026-11-29): the reserve is George's own wallet
- Example: $20 loan, 10% → $22 owed to the lender. Borrower with a discount pays $21; $1 comes from George's wallet; lender receives $22. Loan record stays at $22.
- How the $1 leaves his wallet without the server holding his key (Claude's proposal): George signs ONE approval in his browser giving a small server wallet (the existing gas wallet) permission to move up to a set amount of USDC from his wallet (e.g. $20). At repayment the server pulls exactly the discount from his wallet straight to the lender/vault. The most that can ever leave is the approved amount; he tops up by approving again; he can cancel any time. No key is shared.
- When George's own wallet is the lender on that loan, no transfer is needed: the loan is simply accepted as paid at $21.
- Low-allowance alert at $5 left; when allowance or balance is zero the discount is not offered on new requests.
- Everything else in 6k stands (caps, one per 30 days, never more than half the fees they have paid, switch default off).

## 1d. NEW TIERS (George, 2026-11-30) — replaces the group numbers in sections 1/1b. Admin-only names; borrowers never see tiers.

| Tier | Admin name | Proven monthly income | Limit cap | Step per counted loan |
|---|---|---|---|---|
| 1 | NO LOAN | under ₱10,000 | no loans | – |
| 2 | STARTER | ₱10,000 – ₱14,000 | $25 | up to +$3 |
| 3 | CORE | over ₱14,000 – ₱20,000 | $35 | up to +$5 |
| 4 | GROWTH | over ₱20,000 – ₱25,000 | $60 | up to +$10 |
| 5 | PRIME | over ₱25,000 | $80 | up to +$10 |

Early-repayment spin (all tiers): repaying EARLY (before the loan's second half) but at least 7 days after funding gives one spin instead of a step. Prizes are small and capped: tiers 2–3 win +$1 or +$2; tiers 4–5 win +$3 or +$5. Most spins lose and show "Try again next time", tier 2 loses most often. Repaying in under 7 days gives nothing. A loan held into its second half gives the full step, no spin. Never past the cap.

Claude's fill-ins (George gave guidelines only; change if wrong):
- Tier is decided by PROVEN income (lower of said and shown), per 3.8. Self-reported only = treated as the tier the proof supports; no proof = cannot go above tier 2.
- Everyone starts at $15. The $10 start is gone (tier 1 gets no loan).
- Spin odds: tier 2 win 20% (+$1 15%, +$2 5%); tier 3 win 30% (+$1 20%, +$2 10%); tier 4 win 35% (+$3 25%, +$5 10%); tier 5 win 40% (+$3 28%, +$5 12%). Server-drawn, in settings so they can be tuned.
- Monthly safety cap on total growth per rolling 30 days: tier 2 $3, tier 3 $5, tiers 4–5 $20. Steps, spin wins and game wins all count; game lucky-try may overshoot by $2 as before.
- Existing borrowers whose proven income is under ₱10,000: keep the limit they have, no further growth, can still borrow up to it (team can block individually). New applicants under ₱10,000 get the "Not yet" screen.
- Existing borrowers above their new cap keep their limit and stop growing (unchanged rule). Pre-September 2026 joiners stay legacy.
- Pace engine (6f) and the automatic switch for constant re-borrowers (6j) stay; 6j now means "treated as tier 2's step and spin sizes while at pace level 2+".
- The old "low-income pay any time, spin opens day 3" rule is replaced by this one rule for everyone.
- Registration: income cards must push from self-reported to proof (3.8), band edges become ₱10,000 / ₱14,000 / ₱20,000 / ₱25,000, under ₱10,000 → Not yet.
- Build after the branches are combined, on the combined branch, by the Fable builder; then independent review.

## 1d addendum: tier 1 is a harsher filter, not a blanket ban (George, 2026-11-30)
"We just have a much harsher AI that filters them better, for the ultra poor."
- Under ₱10,000 proven income: default answer is no loan, but the person goes through a stricter AI check instead of an automatic "Not yet".
- Harsh filter (Claude's proposal): every proof required (income proof, one bill, GCash/e-wallet history); AI pass bar 85 instead of 70; ANY flag (late bills over 2 months, lending-app debt that is late, betting, said-vs-shown gap, nothing left after rent/bills/debts, unreadable document) = not now; never auto ✅ — a person confirms every pass.
- Those who pass are treated as tier 2 (STARTER: start $15, cap $25, step up to +$3) and tagged "tier 1 pass" for the team.
- Existing borrowers under ₱10,000: no blanket stop; they keep their limit, and their next request runs the same harsh check (shown to the team, borrower is never told).

## 6m. Data first: everyone gives data at every re-request and early repayment (George, 2026-11-30)
"We are a data financial company first, finding behavioural indicators of who will repay, despite low or high income." Applies to ALL tiers.
- At every new request after the first (not only within 48h): the "Why now?" card (reason, optional note/photo) + one rotating quick question (30 s, one tap each) from a pool: how they will repay this one / what changed since last loan / payday date / any new debt / who else depends on this money. Answers are required to submit; "I'd rather not" exists but is itself recorded.
- At every EARLY repayment (before the second half): one card before the paid screen finishes: "Where did the money come from?" Salary came in / Sold something / Business income / Family helped / Borrowed elsewhere / Other — one tap, required; plus the Messenger check-in rule from 6i.
- Income refresh: proof older than 60 days → ask for a fresh one at the next request (light ask on login, required at request), all tiers.
- Passive signals recorded per loan with no extra questions: hours from funding to repayment, hours from repayment to next request, time of day, which app/exchange the repayment came from, reminders sent before paying, games/quests played, days active, changes of answers between loans.
- One table/view "loan behaviour" with one row per loan: all of the above + tier + outcome (on time / late / default) so indicators can be measured. Admin export. No real names in exports by default.
- Tone: kind, short, "helps us say yes faster"; never framed as suspicion. Borrowers are never shown scores.
- Build: extend the Why-now / check-in work (Opus) after the combine; the dataset view and which indicators matter is a Fable analysis job once data exists.

## 6m addendum: lessons and games are measured too (George, 2026-11-30)
"We want every indicator that would help us." Every lesson, quiz and game in registration, repay and cash-out records per attempt, per account:
- Lesson + check: time on each panel, answers chosen (incl. each wrong pick and which wrong network), number of tries to pass, "read again" taps.
- Pinball / basket / coin toss: started, finished or abandoned, seconds to win, wrong-lane / wrong-sign / wrong-jeep count and which network, switched to the tap version, replays for fun.
- Cash-out and repay checks: wrong picks, time before ticking the box, pasted address later corrected.
- Income questions: time per card, answer changes (Back and re-answer), skipped uploads, "I'd rather not", said-vs-shown choice.
- Quests, quiz, lucky try, Shark Chomp: days played, pass/fail, tries.
- General: finish rate of each flow, where they drop, device/in-app browser, language chosen.
All of it joins the per-loan "loan behaviour" record (6m) and a per-person "learning and care" summary (e.g. got Base right first time, reads before tapping, rushes). Stored server-side keyed to the account; analytics events alone are not enough. Never shown to borrowers; not used to auto-reject until an indicator has been measured against real outcomes.

## 1d correction (George, 2026-11-30): the "+$ max" in the tier table is PER MONTH
- Tier 2: at most +$3 per rolling 30 days, and it arrives as spins of +$1 (+1, +1, +1). No +$2 prize in tier 2.
- Tier 3: at most +$5 per month.
- Tier 4: George wrote "+5 PER MONTH" in this message but "+$10" in his table — UNRESOLVED, ask. Tier 5: +$10 per month per the table.
- So the monthly safety caps in Claude's fill-ins are replaced: the tier's number IS the monthly cap (not $20 for tiers 4–5). Steps, spin wins, game wins and guaranteed bumps all count inside it.

## 1d resolved (George re-sent his table, 2026-11-30): monthly caps are tier 2 $3, tier 3 $5, tier 4 $10, tier 5 $10. Limit caps $25 / $35 / $60 / $80. Tier 1 under ₱10,000: no loans by default (harsh filter per the addendum).

## 1d start amounts (George, 2026-11-30): tier 2 (and tier-1 passes) start at $10. Tiers 3–5 start at $15 (Claude's assumption, unconfirmed). Replaces "everyone starts at $15".

## 3.9 AI income interviewer at registration (George, 2026-11-30)
Goal: George should not have to read everything. After the income proof is read, an AI asks the applicant what is still needed to place them in a tier, processes the answers, and hands the team a decision-ready summary. Problem today: applicants give poor answers to the AI's open questions and get stuck.
Rules:
- One question at a time, very simple words, one fact per question. Prefer tap answers (2–5 options) with "Type it instead"; never an essay prompt.
- It works from a fixed list of FACTS NEEDED to decide the tier, not free conversation: (1) what they keep per month (number), (2) where it comes from, (3) does the proof belong to them and cover a recent month, (4) if said ≠ shown, which is right / where the rest arrives, (5) payday or how often money comes in, (6) who else lives on it, (7) other debts being paid monthly. It asks only for facts still missing or contradicted by the proof.
- Flexible reading of answers: "12k", "12,000", "dose mil", "mga 12", "12-15k", Taglish/Bisaya spelling, emojis, a photo instead of words, "same as before", "ewan/di ko alam". Map to the fact; if a range, take the lower end. If the answer does not answer the question, do not repeat the same sentence: rephrase simpler, then offer buttons, then accept "I don't know" and move on.
- Never stuck: at most 3 tries per fact (ask → simpler → buttons). After that the fact is marked "not given" and the interview continues. Hard cap of 8 questions per applicant. Any long silence resumes where they left off.
- Still pushes: before finishing, one polite last ask for the single most important missing fact ("One last thing and we're done").
- Outcome: tier proposal from PROVEN income only (1d), confidence, which facts are proven / said only / not given, flags, and the 3-line summary for the team card. Missing key facts → a person decides; the applicant is never told a tier.
- Channels: inside the app flow first (cards), same engine for the Messenger follow-up.
- Tone: warm, short, no accusation, "help us understand". EN + Taglish.
- Measured (6m): tries per fact, which rephrase worked, time, drop point.

## 6n. Pandesal marketplace ("Moodeng's Panaderya") — prototype requested by George 2026-11-30
A place where borrowers trade Pandesal for a credit limit increase (and other small things). To keep Pandesal as a reputation score lenders can trust, split it into two numbers: "Pandesal earned" (lifetime, never goes down by spending; what lenders see) and "Pandesal to spend" (a balance). Items (Claude's proposal, prices in settings): +$1 limit boost (the main item; inside the tier's monthly cap, never past the limit cap; if the month is full it is saved and lands next month), one extra lucky try, one spin, −$1 fee coupon, GrabMart voucher. Poorer tiers pay the same Pandesal prices; no item is bought with money. Shows "this month: $2 of $3 used". Prototype first; backend after George reacts.

## 3.10 Video answers and dynamic follow-ups for poorer applicants (George, 2026-11-30)
Why: applicants paste AI-written text; on calls some can barely speak English and their story does not add up. Real case: says ₱18,000/month from construction, shows a ₱100,000 incoming transfer "for 3 months of work" (3 × 18,000 = 54,000, not 100,000); labourers are normally paid daily or weekly, so is he a foreman paid at project end?
- After the income proof is processed, tiers 1–2 (and anyone with a said-vs-shown or arithmetic contradiction, any tier) get VIDEO question cards: the card shows one short question (text + Moodeng reads it aloud optional), they record 15–40 seconds answering in their own words, any language (Tagalog/Bisaya/English). Typing is not offered for these cards unless recording is impossible on their device (then "Type instead" appears after a failed attempt and the answer is tagged typed).
- Processing: the video is transcribed and read by the AI (Gemini, which the project already uses for pre-screening videos): what they said, language, whether it answers the question, numbers and time periods mentioned, whether they are reading from a screen/another person is prompting (existing checks), and how it fits the proof.
- Dynamic follow-ups: the system checks the story with arithmetic and common-sense rules for the stated work (pay period × amount vs transfers seen; daily/weekly pay norms for labour, drivers, vendors; salary vs sales) and asks the NEXT question from what was just said, e.g. "You said ₱18,000 a month. The transfer was ₱100,000. Is that pay for more months, or for a whole team?" then "Are you the foreman who pays others from it?". One contradiction at a time, simple words, max 3 follow-ups, each again answerable by short video or by tap options. Never accuse.
- If the story still does not add up after the follow-ups: no auto ✅, held for a person with the transcript lines and the exact contradiction ("18k × 3 = 54k ≠ 100k; says no team").
- Team card: per video a 2-line transcript summary in English, the original language, a "does not add up" line if any, and a link to watch. 
- Limits: at most 4 videos in total per applicant in this step; each under 40 s; clear progress; can resume later.
- Measured (6m): retakes, seconds spoken, language, typed fallbacks, which follow-up resolved the contradiction.

## 3.10 addendum: how many videos (George raised it, 2026-11-30; Claude's proposal)
Not a fixed number: the interview stops when the key facts are consistent, with a ceiling by tier. One short video cannot carry a whole story, so each video answers ONE narrow question (≤ 45 s).
- Tiers 1–2: 3 base videos + up to 3 follow-ups + 1 "show me" = ceiling 7. Base: (a) "Tell us about a normal work day: what you do and who pays you." (b) "How and when do you get paid? Daily, weekly, or at the end?" (c) "What do you have to pay each month, and what is left?"
- Tier 3: 1 base video (a+b combined) + up to 2 follow-ups = ceiling 3. Tiers 4–5: video only if there is a contradiction (ceiling 2).
- "Show me" video (most informative for poor applicants, hard to fake with AI text): 15–30 s showing their stall / tools / workplace / the app or passbook where pay arrives, while saying one sentence.
- Early stop: if after the base videos everything agrees with the proof, no more videos. Can be split over two sittings (resume link), since the current 12-minute pre-screening has a ~90% finish rate.
- Team gets ONE combined summary (5 lines max) across all videos, not one per video, plus the per-video lines underneath.

## 3.11 Filter desperation, falsehoods and gambling at registration (George + Emma, 2026-11-30)
"The poorer they are the more desperate; we have to filter out desperation, falsehoods, lies and gamblers." Emma: more income evidence is what works.
- More evidence, by tier: tiers 1–2 must give income proof + e-wallet/bank transaction history covering the last 30 days (scrolling screenshots or statement PDF, several files allowed) + one bill. Tier 3: income proof + 30-day history. Tiers 4–5: income proof; history asked only if something does not add up.
- Gambling read (from the history, not from asking): the AI reads every line for betting/casino/e-games names (keep a maintained list in settings: BingoPlus, Casino Plus, ArenaPlus, OKBet, Scatter/"Scatter" top-ups, Color Game, e-sabong names, PAGCOR-licensed apps, generic "casino", "bet", "slots", GCash GGames/"GLife" games) and for patterns: many small cash-ins followed quickly by transfers to the same merchant, activity bursts late at night, cash-in right after a loan app disbursement. Output: betting total for the month, share of money-in, count of days. Hold when betting is above one fifth of proven income or on 8+ days in 30; any betting = flag for the team. The existing "how much do you bet?" card stays but is asked AFTER the read and compared with it (said less than shown = falsehood flag).
- Falsehoods: said-vs-shown (3.8), story contradictions and video answers (3.10), edited/AI-made proof checks (existing), name on proof ≠ account name, history that stops abruptly or misses days, the same document used by another account (existing linked-accounts check).
- Desperation score (team-only, never shown; no auto-reject by itself until measured against outcomes — 6m): nothing left after rent/bills/debts, late bills, 2+ lending apps or late with one, repayments to other lenders in the history, asks for the maximum with urgent wording (existing urgent/CAPS rule), "need it today", borrowing stated as the way to repay, re-registration or linked accounts, messages sent many times in a short span. Score bands: calm / stretched / desperate. "Desperate" = no auto ✅, person decides, and the first loan (if approved) stays at the start amount with pace rules on from day one.
- The AI interviewer (3.9) asks follow-ups from these reads the same way as contradictions (one at a time, kind wording): "We see about ₱3,200 going to BingoPlus this month. Is that right?".
- Wording to applicants never says "gambling problem", "desperate" or "lying".

## 6o. Vouchers are being removed; rewards become Pandesal (George, 2026-11-30; replacement = Claude's recommendation, awaiting his yes)
- No new food vouchers (GrabMart / Moo-Menu / Giftaway / Bitrefill). Wherever the app gave a voucher (repay streak 1/3/5 on time, Moo-Spin prizes, other milestones) it gives a "Claim Pandesal" card instead (e.g. +20 / +30 / +50), and Pandesal is traded in the bakery (6n) for +$1 limit (inside the tier's monthly cap), a spin, a lucky try, or a fee coupon.
- Why Pandesal and not a direct limit increase: limit growth is capped per month ($3–$10), so rewards cannot all be limit; Pandesal can be given freely and the cap still holds at the bakery.
- Claiming is a tap ("Claim 20 Pandesal") so the reward is felt; unclaimed Pandesal waits, never expires in v1.
- GrabMart item removed from the bakery shelf.
- Already-earned, not-yet-claimed vouchers are honoured; issuing stops from a switch date. Voucher code, email tracking and admin lists stay in place but idle (no deletion).
- Real cost left in the reward system: only the fee coupon ($1 from the reserve) — priced accordingly.

## 6p. Limit increases are CLAIMED (George, 2026-11-30) — replaces vouchers as "the reward people care about"
Live data check 2026-11-30: 29 voucher claims by 16 people since 2026-09-25; 22 sent, 3 emails opened, 2 tapped, 4 said "I got it" (email tracking only since 2026-10-30). Nobody cared about vouchers; people care about limit increases.
- Every limit increase (step after a held loan, spin win, lucky-try win, sure-path bump, bakery trade, catch-up) is EARNED by the system but only lands when the borrower taps "Claim +$X". Until claimed the stored limit is unchanged and the dashboard shows a gift/badge "Your +$1 is waiting".
- The monthly cap and limit cap are checked when it is EARNED (so waiting to claim cannot beat the cap); a claim can never fail for cap reasons. Unclaimed increases do not expire in v1.
- The paid screen tells them what they earned and has ONE purple button "Claim +$1" (the limit sign steps up, pin walks). If they leave, one Messenger reminder inside the 24h window: "Your +$1 is waiting. Tap to claim." Time-to-claim is recorded (6m).
- Other milestones (streaks, lessons passed, first on-time repayment, invites) give Pandesal to claim (6o), traded in the bakery. No vouchers.
- Team-set changes and tier placement at approval are applied directly (no claim).

## 3.12 Graduated strictness, limited meetings, and learning who repays (George, 2026-11-30)
"We want the better borrowers but we accept we want poor people too. We need data. Our objective is a mathematical solution to who repays, through behavioural indicators. Anyone who is poor can be discovered to be a good repayer. We can only take a limited number of meetings per day."
- Strictness is graded by proven income, not on/off (replaces the single "harsh filter" of the 1d addendum). Claude's proposed bars (settings, tunable): under ₱10,000: pass 85, all proofs + 7-video ceiling, no flag allowed · ₱10,000–12,000: pass 80, all proofs, one minor flag allowed · ₱12,000–14,000: pass 75, one minor flag · ₱14,000–20,000: pass 70 · over ₱20,000: pass 65. "Minor flag" = a late bill under 2 months, one lending app not late, small betting under the hold line. Major flags (unresolved contradiction, edited proof, betting over the line, linked rejected account) always stop auto ✅.
- Meetings are the scarce resource. Each day's call slots (existing cap) are filled by RANK, not first come: rank = interview score + data completeness + (later) the learned repay score. Reserved shares so the poor are not crowded out (proposal for 8 slots: 3 for under ₱14,000, 3 for ₱14,000–20,000, 2 open). Others wait in a queue with a kind "We'll invite you when a slot opens" and the lessons/games/hub to do meanwhile; position is never shown.
- Exploration so we learn, not just confirm: about 1 slot in 8 goes to a randomly chosen applicant just BELOW their bar (no major flags), tagged "explore". Their outcomes tell us which rules are wrong.
- Learning: every loan's behaviour record (6m) + outcome feeds a simple scorecard (logistic regression on a handful of indicators) once enough loans have finished (rule of thumb ≥ 200 repaid/defaulted loans, ≥ 30 defaults); until then rules only. The score is team-only, never auto-rejects before it has been validated on held-out loans, and is re-fit monthly. Indicators to test first: time-to-repay pattern, re-request speed, first-try Base check, answer consistency, video count needed, betting share, money-source answers, reminder count before paying, claim speed, streak days.
- Open: whether clean, high-scoring applicants can skip the call (video interview counts as the meeting) — George to decide.

## 3.12 addendum: the AI helps them get over the bar (George, 2026-11-30)
The pass marks are not a one-shot gate. When someone is below their bar and the gap is fixable (missing or weak evidence, a minor flag that can be explained, an unclear answer), the AI stays with them and asks for the specific thing that would help: "One more thing would help: a screenshot of your GCash history for this month." / a new, different question / a short video. After each new item it re-reads and re-scores. Flexible: if they cannot give X it offers an alternative Y (e.g. no payslip → employer chat + deposit history; no bill in their name → landlord chat or barangay certificate photo).
- Up to 3 "help rounds", which may happen on later days (resume link; one kind Messenger nudge per round inside the window). Each round asks for at most 2 things.
- Never shows the score or the bar; wording is "almost there", "this helps us say yes".
- Not offered for major flags (edited proof, linked rejected account, betting over the line, unresolved contradiction after follow-ups) — those go to a person.
- If still below the bar after the rounds: "not now", with what would change it next time and a date they can try again (30 days), recorded for the team.
- Measured: which requests lifted people over the bar, by band.

## 6n/6o clarification (George, 2026-11-30): "use the system; the claim cards are just examples"
Pandesal amounts in prototypes are illustrative only. The backend must use the EXISTING Pandesal award rules already in the code (on-time repayment and streak amounts as the points functions define them) — no new invented numbers. Ordinary on-time Pandesal keeps landing as it does today; "claim" applies to limit increases (6p) and to the rewards that replace vouchers (milestones), using amounts derived from the existing rules. Bakery prices are set relative to the real award amounts once those are read from the code.

## 6q. What the engagement layer is FOR (George, 2026-11-30) — the hub design is approved ("immersive")
Purpose, in order: (1) slow eager borrowers down, (2) give them something to do, (3) keep them feeling progress. The loop: repay early → spin → usually no increase → "no problem" → the hub: feed Moodeng, play a game, earn points/luck, fill the sure-path bar, get another chance at a small increase → trade Pandesal in the bakery → offered a fee discount.
- A missed spin must hand off straight into the hub (one button "While you wait"), showing the notch it just filled.
- Fee discounts are offered as a reward (bakery item / medal). They are quietly limited by the fees that borrower has already paid (6k) — this is never shown or explained to borrowers; to them it is simply a reward.
- Every part of the loop stays inside the tier's monthly cap; engagement never becomes a faster way up.

## 6r. Bottle caps ("tansan") and fiesta games: the childlike win feeling (George, 2026-11-30)
"When I was a kid you took the top off bottle caps and underneath there were points you could turn into something. Here it is the credit limit increase. It's about igniting that childlike feeling of success and potential victory and reward."
The loop: repay → spin → usually no increase, BUT they always get a bottle cap → peel it → points underneath (never empty) → next card: "Use your points" → play games with points to win more → the bakery turns points into a limit increase (inside the monthly cap, claimed).
- Tansan (bottle cap): every spin, win or miss, drops a cap. Tap/peel to reveal Pandesal points under the liner: mostly small, sometimes bigger, rarely a "golden cap" (a guaranteed +$1 to claim, inside the cap). Caps are kept in a collection (designs to collect).
- Games played with points (entry costs a few points; winning pays more). Claude's recommendation: make them games of SKILL with a little luck (the better you play, the more you get back), not pure chance, so it feels like a fiesta game and not a casino. Points only — nothing is ever bought with money. Daily limit on points staked so nobody burns everything in one sitting.
- New games, Filipino fiesta/childhood themed (to add to pinball, basket, coin toss, Shark Chomp): Pabitin (prizes hang from a bamboo frame that bobs up and down — jump/tap at the right moment to grab one), Pukpok Palayok (swing to break the clay pot; prizes spill), Sipa (keep the shuttle in the air; count = points), Tumbang Preso (throw the slipper to knock the can). No perya betting games (Color Game etc.).
- The store is the bakery (6n). Prices follow the real Pandesal amounts.
- Everything measured (6m); all limit effects inside the tier's monthly cap; borrowers never see odds.

## 0 addendum — HARD RULE: no real-money gambling (George, 2026-11-30)
"No gambling, absolutely no gambling. Just feelings of reward. Yes we do spins, yes people can gamble points, but NO REAL MONEY GAMBLING — like 'you get 2 dollars cashback for winning this' — NO."
- No game, spin, cap or reward ever pays out cash, USDC, cashback, or anything withdrawable, and nothing is ever bought or entered with money.
- Prizes are only: points (Pandesal), luck, small credit-limit increases inside the tier's monthly cap, and a fee coupon (a reduction on a future fee — never paid out).
- No wording of bet / gamble / jackpot / cashback / win money anywhere.

## 3.10 addendum 2: when they cannot record a video (George approved 2026-11-30)
Known cause: Messenger's in-app browser on Android blocks camera/file pickers; guests cannot easily leave Facebook.
Order of fallbacks on the video card: (1) Try again. (2) "Can't record here? Send a short video to Moodeng on Messenger" — the bot attaches a video sent in the chat to the open interview question (same idea as the Messenger photo intake). (3) "Open in Chrome" help (existing PickerHelp). (4) Type instead (only after a failed attempt), tagged typed.
For tiers 1–2 typed answers do not satisfy a video question: with no real video the interview cannot auto-pass; it is marked "couldn't record" and goes to a person / the call queue, where the same questions are asked live. Typed text is kept as context. Measure: failure rate by phone/browser and which fallback worked.
Unverified until tried live: whether SendPulse delivers video attachments from Messenger with a usable file link.

## 3.11 update (Emma + George, 2026-11-30): a 1-month statement from EVERY borrower
"We need to ask every borrower from now on to submit their bank statements of at least 1 month."
- Registration: a 30-day bank or e-wallet history is required in ALL tiers (was tiers 1–3 only). Tiers 1–2 still add one bill. The income proof (payslip etc.) stays required too; where the history itself shows the income, one upload can serve as both.
- Loan requests: before a new request, the newest 30-day history on file must be recent. Setting `history_refresh_days` (default 30 when switched on): older than that → the request form asks for a fresh 30-day history at the FRONT of the form; the request cannot be sent without it. Applies to every tier and to existing borrowers on their next request (pre-September legacy included — it is evidence, not a limit change). Indonesia unchanged.
- Each new history is read the same way (income, gaps, betting, other lenders) and feeds the team card, the auto-approve line and the behaviour record.
- If someone truly cannot provide one, the alternatives table applies (passbook photo etc.) and a person decides.

## 6s. One wheel, one meaning: Moo-Spin retired for borrowers (owner, 2026-11-30)

- Spinning always means the credit limit. Borrowers only ever see the Limit Spin.
- Moo-Spin (`/spin`, `/spin/CODE`, the food-voucher wheel from #1717) is retired for borrowers: mode stays off/team, the code stays (like vouchers). No borrower link, no bakery item, no Messenger SPIN reply promise.
- Its "read or watch, answer one question, get a try" campaign mechanic moves to the lucky try: a campaign link gives one lucky try (same rules as every lucky try: counted repayment in the last 30 days, inside the tier's 30-day number, no overshoot, tier 1 never, Indonesia never).
- Shark Chomp level 3 gives a lucky try (already so in the release). The bakery's "Moo-Spin for 15 Pandesal" item is removed; the lucky try item stays.
- The words "cash prize" (and bet, gamble, jackpot, cashback, win money) are removed from every screen and message in every mode.
- Built in the follow-up branch `voucher-mode-copy`, after the release deploy.

## 6t. The only two rewards (owner, 2026-11-30)

Rewards and engagement are paid in exactly two things: credit limit increases, and Pandesal points that buy credit limit increases. A spin is fine when its outcome is one of those. Never free money, USDC, vouchers, food or gift codes as a reward.

## 6u. Invites pay Pandesal; shareable moments (owner, 2026-11-30) — TO BUILD LATER, remind the owner

- Borrower invites ($2 per friend who repays on time, +$20 per 10 friends) switch from USDC to Pandesal, under the same repayment rules as every other reward. Partner / affiliate codes keep paying money (that is marketing work, not a borrower reward).
- Shareables: after a repayment (and maybe after a game) offer "share your win" to Facebook etc. The owner's constraint: people must not feel bad or exposed for borrowing, so a share must never say they borrowed money or are in debt. Wording to design: celebrate the growing limit / streak / Moodeng, not the loan. Not designed yet.
- Status: noted only. Do after the release deploy is finished; remind the owner then.

## 6v. Owner answers, 2026-12-01 00:xx

- Shark Chomp's in-game wheel stays: its prizes are in-game bread and snacks only (no money, no vouchers), which fits 6t. Intended flow: a Limit Spin that wins nothing offers "play a game" (the While-you-wait hand-off, built); games earn Pandesal (tansan games, built, switch `games` off).
- Blog essays keep "loan shark" (SEO pages, not borrower copy).
- Returning borrowers from the old system must add income information like everyone else (= `income_ask` on their next request; no freeze).
- High scorers never skip the call: a clean result only means "approved to book a call".
- Bakery prices and game prizes: set by Claude. Aim: people can earn a lot, so engagement leads to limit increases; the tier's monthly cap remains the safety limit on growth.
- No separate "richer lending-app" card: richer applicants prove income, book a call and land in a higher tier.
- First on-time repayment giving Pandesal twice (the automatic +10 plus the +10 first-on-time reward): kept, in line with "earn a lot".

## 6w. Late within 48 hours = half step (owner, 2026-12-01)

Repaid late but within 48 hours after the end of the due day (Manila): half the on-time step, whole dollars rounded down, remainder banked as a half-step credit (two halves = +$1), inside the 30-day number and cap, earned then claimed. More than 48 h late: nothing. Grace repayments are not on time for sure path, streaks, Pandesal or spins. Any late repayment → fresh income information on the next request. Gate-open rules only.

## 6x. Early repayers always get something (owner, 2026-12-01)

Repaid within 7 days of funding: one Pandesal spin (always a prize, Pandesal only, never the limit), then a prompt to play a game or visit the bakery. Only when Pandesal spending is on for that person. Unchanged: ≥7 days early = limit spin; second half on time = step; late within 48 h = half step; later = nothing.

## 6y. Daily loop (owner, 2026-12-01: "they might come back each day, they should play, spin each day, play games, earn points")

Every day, for borrowers in good standing (approved, not overdue, not Indonesia), when Pandesal spending is on: one free daily Pandesal spin (always a prize, never the limit), feed Moodeng, up to 3 game plays; a come-back streak with bonuses on day 3/7/14; a "Today with Moodeng" checklist card on the dashboard. A repayment within 7 days adds one extra spin that day (6x). Overdue borrowers: "Pay first", nothing earned. Daily earnings capped (~25); the limit still grows only through earned-and-claimed raises (counted repayment + monthly cap). Open: a non-limit place to spend Pandesal when the month's limit growth is used up (e.g. Moodeng outfits) — needs art.
