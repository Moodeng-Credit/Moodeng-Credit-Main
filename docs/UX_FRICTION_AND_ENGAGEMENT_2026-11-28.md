# Where users get stuck, and how to keep them engaged (2026-11-28)

Evidence from PostHog (project 492261), the live database and Messenger logs for the last 60 days (2026-09-29 → 11-28).
Six research agents each covered one part of the flow. The headline numbers marked ✔ were re-run by hand afterwards.
Companion to `LIMITS_AND_GAMES_RESEARCH_2026-11-28.md`. No borrower names or IDs here; quotes are paraphrased.

Every fix below is something we control in our own app, copy, bot or schedule. Nothing needs a new provider.

> **Read this first**
> - **Samples are small.** About 50 funded borrowers, 22 loans repaid in November. These are patterns, not proof.
> - **The flow changed inside the window.** Pre-screening started 11-18, repay/cash-out step events 11-08, the fast-repay notice 11-24. "Now" means the last 14 days.
> - **PostHog's team filter is empty** ✔ (cohort 388042 has 0 members), so team and test accounts are mixed into every PostHog number. Checked against the database ✔: 3 of the 29 repay-screen users and 2 of the 32 cash-out senders are test accounts; all 6 who saw the fast-repay notice are real borrowers. PostHog counts below are therefore up to about 10% high. Anonymous-visitor numbers (speed, dead taps) can't be checked this way.
> - **Counts differ a little from the earlier doc** (54 borrowers / 86 loans with a stricter test filter, against 58 / 102). Same story either way.
> - Code paths are from `staging` at 27 Nov; the main checkout is on an older branch.

---

## The short version

1. **The call is where we lose people and time.** Sign-up to first loan takes a median of 13 hours; 5.2 of those are waiting for the call. Every other step takes 12 minutes or less.
2. **The ✅ confirm step drops more calls than we hold.** In 14 days, 45 bookings (41 people) were dropped for not tapping ✅ ✔, against 27 calls attended. Only 3 of the 41 ever attended later. At least a quarter were reachable: 16 of 58 (60 days) messaged us within 3 hours of the cancel.
3. **Half of the people who open Repay do it in the first 2 days, and we tell them "it won't count".** 15 of 29 opened Repay within 2 days of funding; 13 went into the how-to-pay guide; 5 actually repaid that early.
4. **Borrowing again got slower.** Loans paid 1–13 Nov: 7 of 12 asked again within an hour. Paid since 14 Nov: 0 of 10, median 20 hours ✔.
5. **Pandesal points never touch the limit.** They are never spent; their only effect is a tier badge and a food voucher. The app's own copy says trust "unlocks" Credit Level.
6. **Borrowers do come back** (app opened on 22% of loan-days; 61% of those visits are on days with nothing to do), **but none of the pages they open says anything about their limit.**
7. **The app is slow on Android** (main content appears after 5.1–5.6 s for the slower quarter of users, 2.0 s on iPhone) and getting slower.
8. **We can't measure engagement after approval.** The dashboard, paid screen, spins, games and invites send no PostHog events.

---

## The funnel (database, PH sign-ups, test accounts out)

| Stage | 60 days | 14 days | Since 11-21 |
|---|---|---|---|
| Signed up | 259 | 167 | 40 |
| Contact verified | 208 | 144 | 33 |
| Pre-screen started / sent (exists since 11-18) | 54 / 47 | 54 / 47 | 31 / 26 |
| Call booked | 119 | 83 | 21 |
| Call attended | 45 | 30 | 9 |
| Approved | 46 | 30 | 9 |
| KYC approved | 41 | 30 | 9 |
| First loan requested | 45 | 29 | 8 |

Sign-ups fell from about 20 a day to about 5 after 11-20, so the last column is thin.

| Wait (14-day sign-ups) | n | Median | 75th percentile |
|---|---|---|---|
| Sign-up → contact verified | 144 | 2 min | 4 min |
| Pre-screen start → sent | 47 | 12 min | 24 min |
| Sent → team OK | 46 | 11 min | 41 min |
| Team OK → call booked | 39 | 10 min | 32 min |
| **Booked → attended** | 29 | **5.2 h** | **18.1 h** |
| Approved → KYC approved | 30 | 11 min | 19 min |
| KYC → loan requested | 29 | 5 min | 11 min |
| Requested → funded | 29 | 11 min | 26 min |
| **Sign-up → first loan** | 29 | **13.0 h** | **25.3 h** |

---

## Stage by stage

### 1. Sign-up and codes

| What users do | Evidence | Fix |
|---|---|---|
| Wait for the app to load | Android: `/sign-up` 3.4 s, `/sign-in` 3.6 s for the slower quarter. All 110 pages load in one bundle (`src/App.tsx`) | Load admin, lender, affiliate and wallet pages only when opened |
| Ask for the SMS code again | SMS: 67 of 75 verified, but 26 asked 2+ times. Email: 25 of 34 verified | Phone first. On the email code screen add "check spam" and a switch to SMS |
| Leave before anything shows | About 30% of sessions end in under 5 s with no tap; 1,014 of 1,925 entry sessions have no load time recorded | Same bundle fix. Can't be measured better than this today |

Invite step (15 of 26 added a code) and About-you (29 of 32 answered) show no problem. Facebook login outcome isn't tracked.

### 2. Connect Messenger and WhatsApp

Messenger is in good shape: 133 of 154 recent sign-ups connected (86%, up from 67%).

| What users do | Evidence | Fix |
|---|---|---|
| Connect Messenger, never get to WhatsApp | 44 of 133 have no WhatsApp; 30 are normal accounts. 12 of 24 who never saw the WhatsApp card were last seen "leaving for Messenger" | Put the WhatsApp step in the bot's "Facebook connected" message, as a link that opens WhatsApp with the code filled in |
| Hit "Messenger didn't open" | 48 of 99 Android Chrome users; 44 still finish (median 37 s) | On Android Chrome show the copy-and-paste card straight away |
| Tap "Open WhatsApp and hit send", nothing happens | 7 people rage-tap it (6 in the last 14 days); the link doesn't open WhatsApp inside Facebook's browser | Add a copy-the-message fallback (`WhatsAppRemindersCard.tsx`) |
| Tap locked cards and labels | 5 on the locked WhatsApp card, 35 on "Not Verified" on the request board | Make them links to the step they name |

Once the WhatsApp card is tapped it works: 97 of 107 finish.

### 3. Pre-screening

Not a stall. 27 of 33 who started reached "waiting" (82%); median 12 minutes.
Slowest step is the intro video (median 140 s, up to 7 views). Fix: show "type instead" after the first failed recording.
One person looped proof → sending about 20 times; worth a look. `/screen` is the slowest page (7.4 s).

### 4. The call — the biggest loss

| What users do | Evidence | Fix |
|---|---|---|
| Miss the ✅ tap and lose the slot | 45 bookings / 41 people released in 14 days ✔. 3 later attended, 22 rebooked, 20 ended rejected | Ask for ✅ at booking and again 3 hours before, not only in the last hour |
| Message us but still get cancelled | 60 days: 16 of 58 released people messaged within 3 hours after; 4 messaged inside the confirm window. So a quarter or more were reachable; the rest may be true no-shows | Count any Messenger message from them as "I'm coming" |
| Book a morning slot and not show | Before 14:00 Bangkok: 4 of 41 showed. 20:00–23:00: 22 of 51. (Slot time exact for only 27 of 127) | Offer evening slots first; push pre-14:00 to the bottom |
| Lose the call and never rebook | 27 of 167 recent sign-ups sit at "call lost, not rebooked". The reminder reached 7, 1 booked | Put the three soonest evening slots in the cancel message itself (only for people who aren't rejected) |
| Swipe on the connect / call page and nothing scrolls | Since 11-16 (after the contacts-step fix): 91 of 144 phone visitors (63%), about 10 dead swipes each ✔. Other pages for comparison: dashboard 41%, request board 25%, sign-up 7%, 1–4 swipes each | `ConnectStep.tsx` still has three inner scroll boxes ✔. Do what #1533 did on the contacts step: the page scrolls, the button is pinned |
| Ask "any result?" after the call | 47 messages, 29 people, mostly no answer until a decision | Auto-reply with their real status |

**A free signal:** people who messaged us between booking and the call showed up far more (18 of 37 who showed, against 6 of 29 no-shows). One easy question right after booking ("Reply YES when you've saved the time") both confirms the slot and predicts attendance.

Call logistics is also the top Messenger topic: 137 messages, 60 people, 21 had to ask twice.

### 5. KYC and loan request

KYC is fine: 51 of 54 passed. Funding is fine: 39 of 39 funded, median 12 minutes.

| What users do | Evidence | Fix |
|---|---|---|
| Write a reason that's too short | 26 of 55 form errors in 14 days; 23 of 44 people hit an error twice | Live character counter (`LoanRequestModal.tsx`, 40-character minimum) |
| Get warned about our own fixed fee | "Low return" nudge fired on $25 → $27.50 (4 times, 2 people) | Bug: skip that check when terms are fixed |

### 6. Cash-out

| What users do | Evidence | Fix |
|---|---|---|
| Open cash-out again and again | Median 6 opens before the first send ✔; 24 of 32 needed 3+. Median 51 minutes | See next row |
| Tap the "recommended" QR card, then give up on it | 19 of 32 senders tapped QR first, then used GCrypto or PDAX. Only 4 of 27 who chose QR ever sent that way (it needs a second ID check) | Show QR as recommended only if that ID check is already passed. Otherwise put their last-used exchange first |
| Ask us for the steps by hand | 75 messages, 31 people; 16 asked twice. The 1–4 reply in the funded message was used by about 3 | Buttons in the funded message instead of typed numbers |
| Get reloaded mid-flow | The new-version reload hit `/withdraw` 19 times and `/repay` 7 times | Hold the reload while a cash-out or repay is open (`staleChunkReload.ts`) |
| Not reach "done" on PDAX | 7 sent, 1 reached done | Shorten the guide; lead with "your USDC is already pesos" |

### 7. Repay — and the early repayers

| What users do | Evidence | Fix |
|---|---|---|
| Open Repay right after getting the money | 15 of 29 within 2 days; 12 of 16 within 48 hours of cashing out | See "Stop saying no" below |
| Need several tries to pay | The 9 who paid took a median of 3 sessions and 3.4 hours. (13 others opened Repay and haven't paid, but most aren't due yet, so that is not a failure rate.) Stalls are at buy-and-send | Make the first Repay screen a status card (amount, due date, best day), with "Pay now" separate |
| See the "won't count" notice | 6 people in 3 days (dashboard only). None paid early afterwards, so it does its job. 2 opened Repay anyway and 1 went into the pay guide | Keep the rule; give them something to do (practice mode below) |

### 8. Right after repaying

This is the most intense moment in the product: 9 people who had just repaid sent 171 messages within 48 hours (about 19 each on average), mostly about borrowing again and their limit.

| What users do | Evidence | Fix |
|---|---|---|
| Try to borrow again and hit old steps | 0 of 10 re-requested within an hour since 14 Nov ✔. In the next 24 hours, of 9 people tracked: 4 hit contact-verify again, 3 the low-return nudge, 2 the income-document gate | For repeat borrowers with both lines verified, skip those steps and prefill from the last loan: one screen |
| See "+N Pandesal points" as their reward | The only reward line when there's no level-up (`Repay.tsx`) | Show "Next limit $X — borrow $Y, pay after [date]" instead |
| Get a limit-up message with a bare link | Link goes to the homepage, not the request form | Deep-link to the form |

The slowdown lines up with the both-lines rule (11-15) and the 48-hour rule (11-18). That is a likely cause, not a proven one.

---

## Stop saying no: what to say instead

| They ask | Today | Say instead (using what exists) |
|---|---|---|
| "If I pay now, can I borrow again / get more?" (43 messages, 16 people; 6 kept asking for days) | "Wait" | Their own dates: "Pay today: limit stays. Pay from [date]: level up + spin." Plus a "Remind me" button |
| Opens Repay on day 1 | "This won't count" | "Get ready to repay": save their exchange, show the peso amount, set the reminder. They leave having done something |
| "I paid, why is my limit still $15?" | Nothing visible | Next limit and the date on the paid screen and in the "Loan repaid" message |
| "Any update?" after the call | Silence | Real status, expected time, and something to do while waiting |
| "My slot was cancelled, give me a chance" | A strike | One-tap rebook if they come back within 3 hours |
| Messages at night (17% arrive 22:00–10:00) or on website chat (16 of 19 got no human reply) | "We reply after 10 AM" | Same note, plus their own status card: limit, next date, invite code |

---

## One loop, built from what we have

**What Pandesal points are for today:** a tier badge and a ₱50–150 food voucher at 60 / 200 / 400 points. They are never spent. The limit code and the ceilings don't read them ✔. Meanwhile the dashboard tour says "Trust is what you build; Credit Level is what that trust unlocks" ✔, and the bot calls points a "reputation signal" ✔.

**What the evidence does and doesn't say about rewards:**
- **Borrowers do look for progress.** On the dashboard, 44 people tapped See My Next Milestone and 40 tapped Get (reward). Right after repaying, 10 of 19 opened the milestones page.
- **They don't ask about points or vouchers.** 2 messages in 60 days; REWARD, SPIN, DOCS and PROOF typed 0 times.
- **The games can't be judged yet.** Limit Spin went live today. Moo-Spin is still in team mode. Shark Chomp (since 11-25) is for people waiting on a call: about 10 visitors against roughly 20 bookers in that time, and 2 of the 6 signed-in visitors were test accounts.
- **Personal invite codes:** 161 made, 3 friends joined.

**Where the pieces dead-end (from the code):**
- Shark Chomp and the Limit Spin both end on the game page with no way back to the dashboard or a loan.
- Moo-Spin can only be reached from Chomp or a typed keyword.
- The paid screen's only reward line, when there's no level-up, is "+N Pandesal points" ✔.

**The loop: every screen points at the next limit.**
1. **Dashboard track shows the limit, not points.** Feed the hero track from the "next loan $X" steps `NextLoanCard` already works out. No new table.
2. **Paid screen always shows the next limit and date** (same data).
3. **Quiet days get one job.** 31 of 52 borrowers open the dashboard on days with nothing due. Show the pay-window countdown there, and a reward that is visible now and lands when the 2nd half starts (`limit_boost_spins.unlocks_at` already works this way).
4. **Games end with "See your next limit" / "Borrow again".**
5. **Limit-up message opens the request form.**

**Points:** either make them count toward something inside the ceiling (the earlier doc's +$1–2 limit wins), or take them off the screens and fix the copy. Leaving copy that promises an effect that doesn't exist is the worst of the three.

---

## Better credit signals without asking for more

**No link between any sign-up answer and repayment can be shown yet.** Only 16 profiled borrowers have loans that have come due, and no pre-screened borrower does.

So don't add questions. Use behaviour we already see:

| Signal | What it shows so far | Cost to the user |
|---|---|---|
| Replied on Messenger between booking and call | 18 of 37 who showed vs 6 of 29 no-shows | None |
| Paid a loan within 7 days | 13 borrowers, 0 ever late (earlier doc) | None |
| Opened Repay and the pay guide early | 13 of 15 early visitors; outcome not yet known | None |
| Days the app was opened during a loan | Median 2 per loan; link to on-time payment not yet tested | None |

**Empty fields:** Instagram/TikTok handle and location are filled for 0 of 259; the handles appear only in admin screens ✔, so nothing is being asked there. Income description (10 filled) and Facebook profile URL (1) are asked or stored and not used by anything.

**Re-test in January** when the December loans have come due.

---

## What we can't see (fix first; it's cheap)

- **Add the team to PostHog cohort 388042.** It's empty, so nothing is filtered.
- **Email addresses are reaching PostHog** in `/auth/verify-code?email=…` page addresses: 882 events from 104 people, still happening on 11-27 ✔. Strip it.
- **No events after approval.** Add: paid screen shown, borrow-again tapped, next-loan card shown/tapped, limit spin shown/spun/result, Chomp start/level/over (today in Clarity only), invite share/copy, limit-up link arrived, help topic opened. Server-side: level-up, spin unlocked.
- **QR and bank cash-out** have no step events after selection.
- **Bot and team replies on Messenger aren't logged**, so reply time can't be measured.
- **The Chrome/Safari hand-off splits one person into two.** Pass the PostHog id through the hand-off link.
- **"Script error." noise** (280 events, 113 people, from scripts Facebook's browser injects) hides real errors. Filter it in `src/main.tsx`.

---

## Suggested order

| # | Change | Why first | Size |
|---|---|---|---|
| 1 | Call confirm: ask earlier, count any message as ✅, rebook slots in the cancel message | Largest loss: 41 people in 14 days | Small–medium |
| 2 | Fix the call-page scroll trap | 91 of 144 visitors since 11-16; fix already exists elsewhere | Small |
| 3 | Paid screen and "Loan repaid" message show next limit + date; limit-up link opens the form | Answers the top complaint at the most intense moment | Small |
| 4 | One-screen "Borrow again" for repeat borrowers | 0 of 10 within an hour, was 7 of 12 | Medium |
| 5 | Repay "get ready" mode + "Remind me" in place of the fast-repay notice | Half of repay traffic | Medium |
| 6 | Cash-out: QR recommended only when usable; last-used exchange first | 6 opens and 51 minutes per cash-out | Small |
| 7 | PostHog: fill the cohort, strip the email, add post-approval events | Everything above needs measuring | Small |
| 8 | Split the bundle | Every Android user, every page | Medium |
| 9 | Small bugs: low-return nudge on fixed terms, reload mid-flow, iPhone wallet-create retry, WhatsApp link fallback | Each small; together they remove dead ends | Small |
| 10 | Evening-first call slots | 4 of 41 morning slots happen | Small |
| 11 | Dashboard track shows the limit; decide what points are for | Needs George's call on points | Medium |

### Decisions for George
1. Pandesal points: make them count toward the limit, or remove them from the screens?
2. Call confirm: is any Messenger message enough to hold the slot?
3. Early repayers: is a "get ready / remind me" mode enough, or should an early payment earn something visible that unlocks later?
4. Morning call slots: hide them, or only rank them last?

---

## How these numbers were made

- **Stages and waits:** per-user first timestamps from `pre_screenings`, `call_events`, `video_call_no_shows`, `state_events`, `loans`; PH, non-test, non-lender sign-ups.
- **Released calls:** `loan_access_requests` where `kind='call'`, `status='expired'`, `decided_by='unconfirmed-slot-released'`.
- **Re-borrow speed:** paid time = `coalesce(repaid_at, offplatform_settled_at, updated_at)`; next request = that borrower's next `loans.created_at`.
- **Cash-out, repay, form:** PostHog `withdraw_*`, `repay_step`, `repay_guide_step`, `payment_step`, `loan_form_*`, per person; early repay joined to `loans.funded_at`.
- **Speed and dead taps:** `$web_vitals`, `$dead_swipe`, `$dead_click`, `$rageclick`, `$autocapture` on `moodeng.app`, phones and tablets, non-admin pages. "Slower quarter" = 75th percentile.
- **Messages:** `messenger_contact_events` (1,946 messages, 194 people) and website chat; themes by keyword in English and Taglish, about 850 read by hand. Counts are approximate. WhatsApp inbound not covered.
- **Rewards:** code trace on `staging`; counts from `trust_point_events`, `spins`, `spin_tickets`, `limit_boost_spins`, `voucher_claims`.
- **Return visits:** `$pageview` for 52 funded borrowers by their own ids, days in Manila time. Trust people and days, not view counts (a pageview fires on every route change).
