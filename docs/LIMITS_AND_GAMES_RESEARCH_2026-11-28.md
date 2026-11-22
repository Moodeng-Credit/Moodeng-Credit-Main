# Credit limits, games and vouchers: what the data says (2026-11-28)

Research for George's proposal on new limit rules (income tiers, an age rule, rent, the game, and dropping vouchers).
All numbers come from the live database (project `qplmmxynzxzkfxtayoqr`) on 2026-11-27/28. Test loans, test users and refunded loans are left out.
There are no borrower names, usernames or IDs in this file. Quotes are paraphrased.

> **Read this first: the samples are small.** 58 borrowers, 102 funded loans, 13 early payers, 1 loan overdue, 3 paid late.
> These numbers show a pattern, not proof. Check again once the December loans are due (see "What to watch").
> A few borrowers are in Indonesia, so the peso conversions don't apply to everyone.

> **Correction:** an earlier chat answer said 4 loans were never paid, including a $100 loan "at the top of the ladder".
> That was wrong. Two of those were $15 loans refunded the day after funding. The $100 loan was repaid in full; it was marked Paid but had no repaid time saved.
> Only **one** loan is overdue: a $15 first loan, 4 days past due.

---

## The short version

1. **People who pay early are the safest group so far.** 13 borrowers paid a loan back within 7 days. None has ever been late or failed to pay.
2. **Every problem loan was a first loan from someone who never paid early.** 3 first loans were paid late and 1 is overdue (4 days, $15).
3. **Early paying is mostly a low-income habit.** 8 of the 13 early payers earn under $400 a month (about ₱23k). Most paid within 2 days on $15–20 loans. That fits George's view: they want a small win, not to cheat us.
4. **We haven't lost money on big limits.** Every loan of $35 or more that has come due was repaid. The risk so far is in first loans.
5. **Borrowers care about their limit, not vouchers.** In about 2,150 Messenger messages from 213 people, the limit came up 33 times (11 people). Vouchers came up twice (2 people), and both were confused.
6. **Vouchers barely get used and cost a lot of work.** Only 4 people ever tapped "I got it". Grab has no ₱50 voucher, Xoxoday has no Grab in the Philippines, and Giftaway charges a fee and must be prepaid.
7. **The games are too new to judge.** Limit Spin: 0 spins yet. Moo-Spin: 0 real spins. Shark Chomp: 2 players reached level 3.

---

## 1. How people repay

Each loan is placed by how fast it was repaid. Late = paid more than 1 day after the due date.

| How the loan went | Loans | Borrowers | Avg amount | First loans |
|---|---|---|---|---|
| Paid in under 2 days | 11 | 8 | $14.50 | 7 |
| Paid in 2–7 days | 5 | 5 | $16.00 | 5 |
| Paid after 7 days, before halfway | 1 | 1 | $15.00 | 1 |
| Paid in the 2nd half of the loan | 33 | 16 | $31.60 | 12 |
| Paid late | 3 | 3 | $16.30 | 3 |
| Overdue | 1 | 1 | $15.00 | 1 |
| Still open | 48 | 47 | $22.90 | 29 |
| **All** | **102** | **58** | **$24.10** | **58** |

### By borrower

A borrower counts as an "early payer" if they ever paid a loan back within 7 days.

| Group | Borrowers | Loans repaid | Ever late or unpaid | Open now |
|---|---|---|---|---|
| Early payers | 13 | 20 | **0** | 9 loans, $185 |
| Normal payers (2nd half of the loan) | 13 | 31 | 1 (late on their first loan, on time since) | 9 loans, $455 |
| First loan late or overdue | 3 | 2 | 3 | 1 loan, $20 |
| Only open loans so far | 29 | 0 | – | 29 loans, $440 |
| **All** | **58** | **53** | **4** | **48 loans, $1,100** |

### Early payers by self-reported income

| Income (sign-up answer) | About in pesos | Early payers |
|---|---|---|
| under $200 | under ₱11.6k | 3 |
| $200–400 | ₱11.6k–23k | 5 |
| $400–700 | ₱23k–40k | 3 |
| $700+ | ₱40k+ | 2 |

### What early payers do next
- Most borrow again within days. Their next loans are bigger than the first one.
- No one has yet grown their limit through fast small repays and then disappeared. One borrower took three $10 loans, paid each within a day, then stopped borrowing.
- **Their 9 open loans ($185) come due in mid to late December. That is the first real test.**

### Where the risk is
- All 4 problem loans were first loans of $14–20. 3 were paid late and 1 is overdue: a $15 loan, 4 days past due, from a 20-year-old earning under $200 a month.
- Every loan of $35 or more that has come due was repaid. The biggest loans out now ($60–100) are with borrowers who have repaid 3–6 loans.

---

## 2. Age (from the Didit ID check)

| | Count |
|---|---|
| Approved borrowers with an ID date of birth | 66 |
| Under 22 | 6 (9%) |
| 22–25 | 12 |
| Funded borrowers under 22 | 5 (ages 19–21) |
| → repaid early, no problems | 2 |
| → overdue (the only overdue loan, 4 days) | 1 |
| → still open | 2 |

**What this means:** one of the three under-22s with a finished loan is the only overdue borrower. That's worth watching, but 3 people are too few to support rejecting everyone under 22. The rule would cut about 9% of approved borrowers. A safer option is to start under-22s on the slow ladder rather than reject them.

Use the ID date of birth (`kyc_identities.date_of_birth`), not the age typed on the "About you" card.

---

## 3. Income and rent data we have

- **Sign-up income is in dollar bands:** under $200 / $200–400 / $400–700 / $700+. These don't match George's peso cut-offs (₱10k / ₱15k / ₱20k / ₱25k). At ₱58 to the dollar: $200 ≈ ₱11.6k, $400 ≈ ₱23k, $700 ≈ ₱40k.
- **Only 14 people have a proof of income we can read a monthly figure from.** That's too few to put borrowers into peso tiers today.
- **Rent:** sign-up already asks for monthly expenses (under $50 / $50–150 / $150–300 / $300+). With only 4 problem loans, it shows no clear link. Rent is not asked separately.

**To use peso tiers,** the sign-up question needs to ask income in pesos with those cut-offs. A rent question should only ever lower a limit, never raise it, because it's self-reported.

---

## 4. The games

| Game | Live since | Real plays recorded |
|---|---|---|
| **Limit Spin** (+$2 to +$5 after repaying, low income only) | Loans funded from 2026-11-28 | 0, since no loan has qualified yet |
| **Moo-Spin** (voucher wheel) | 2026-11-22 | 0 real spins |
| **Shark Chomp** (game while waiting for the call) | 2026-11-25 | 2 people reached level 3 (spin tickets not used yet); 1 got pandesal points |

How often people play Shark Chomp is only in PostHog, not in the database.

### Closest evidence: rewards for repaying (since September)
- 16 borrowers got a ₱50 voucher for repaying on time or reaching a new tier.
- 13 of them (81%) borrowed again. Those later loans: 5 paid on time, 0 late, 13 still open.
- That's encouraging, but it doesn't prove the voucher is the reason. People who repay tend to borrow again anyway.

### The wheel gives more than George's targets
- The spin odds are +$2 25%, +$3 60%, +$4 10%, +$5 5%. That's **about +$3 per spin** on average.
- Someone earning ₱8k who repays 3 times a month would gain about **$9 a month**. George's target for under ₱10k is $2 a month.
- **Recommendation:** don't change the odds. Add a cap on how much the limit can grow per month. Every repay still spins and still wins. Once the cap is reached, the spin pays pandesal points and the screen shows the date their next boost opens.
- **Don't make the wheel lose more often for people under ₱10k.** That group pays early and has a clean record. Their main complaint is already "I repaid, why is my limit still $15?"

### Do the games make people feel they're doing something? (checked 2026-11-28)
- **We can't tell yet.** The database only shows 3 Shark Chomp players: 2 reached level 3 while waiting for their call (both were later rejected, so their spin tickets were never used), and 1 approved borrower cleared levels 1–2. How many people open the game, and for how long, is only in PostHog. That check wasn't run because Claude in Chrome was disconnected.
- **Call attendance since Shark Chomp launched** (2026-11-25 evening): 8 calls, 3 attended, 5 with no result saved yet. Too early to compare with before.
- **The games sit in the wrong place for most borrowers.** Shark Chomp runs *before* the call. The Messenger complaints are about the moment *after* repaying ("I repaid, why is my limit still $15?"). Today only low-income borrowers get something at that moment (the Limit Spin, from today). Everyone else who pays early gets nothing visible until their next full-limit loan is repaid in the 2nd half.
- **Suggestion:** give every repayment a visible win right away. Spin on the Paid screen for everyone. If they paid early, the result is shown now and **unlocks** when the loan's 2nd half starts (the low-income spin already works like this on day 3). They get the small win the moment they pay, and the rule against growing the limit too fast stays.
- **To measure it properly:** save a database row when someone opens Shark Chomp, clears a level, or sees a spin, so this question can be answered without PostHog.

---

## 5. Vouchers

### What borrowers said (Messenger)

Sources: the SendPulse log (`messenger_contact_events`, 2,148 messages from 213 people; the support inbox `widget_messages` holds a copy of most of them) and 70 website chat messages.

| Topic | Messages | People |
|---|---|---|
| Credit limit | 33 | 11 |
| Vouchers or food rewards | 2 | 2 |
| Spin or games | about 1 | 1 |

**About the limit** (paraphrased):
- "If I pay now, can I get $40?" / "If I repay today, will my credit go up?" Early payers are chasing a limit increase. This is the small win.
- "I already paid, why is my limit still $15?" came up again and again. One person added that they want to stay loyal to the app.
- "You raised me to $35, then back to $25 :(" A limit that drops hurts.
- People plan around the limit: a mini store, school orders, a phone for family, the electricity bill before payday.

**About vouchers:**
- One person claimed the food voucher and expected it to show up in GCash.
- One mentioned the ₱50 voucher only in passing, inside a complaint about their limit.
- Nobody asked for a voucher or thanked us for one.

### What the voucher records show (`voucher_claims`)

| | Count |
|---|---|
| Claims | 29 |
| Sent | 22 (₱1,150) |
| Still pending (some since Sep/Oct) | 6 |
| Email delivered (tracked) | 5 |
| Email opened | 3 |
| Link tapped | 2 |
| Tapped "I got it" | 4 |

Email tracking only started on 2026-10-30, so the delivered/opened/tapped counts miss earlier sends. "I got it" is the fairest measure.

### Supplier side
- About 45 emails with Giftaway, Xoxoday and Reloadly.
- Grab has no ₱50 voucher.
- Xoxoday has no GrabFood or GrabMart in the Philippines.
- Giftaway charges a 10% service fee (plus VAT on that fee) and must be topped up in advance. Our balance is still ₱0.

**What this means:** vouchers are a lot of work, people barely use them, and nobody asks for them. Replace them with small limit wins.

---

## 6. George's proposal vs what's live now

| Rule | Live now | Proposal | Recommendation |
|---|---|---|---|
| Age | No age rule | Reject under 22 | Use the ID date of birth. Start under-22s on the slow ladder; don't reject them yet (only 3 with a finished loan) |
| Rent | Expenses band at sign-up | Ask rent | Ask it in pesos. Only use it to lower a limit |
| Under ₱10k | $35 ceiling, spin +$2–5 per counted repay | Start $10, +$2 a month (not students) | Keep the $15 start (a $10 loan earns $1 in fees, less than a call costs). Cap growth at $2 a month |
| ₱10–15k | ₱12k+ reaches the $60 ceiling with +$10 steps | +$5 steps; cap not set | Choose the cap. Suggest $35–45 |
| ₱15–20k | $60 ceiling | +$10, cap $45 | Don't lower people already above $45 (ceilings never lower today) |
| ₱20–25k | $60 ceiling | +$10, cap $60 | Same as today |
| Over ₱25k | $60, or $140 with approved proof of ₱23k+ | +$10, cap $80 | $80 only with approved proof, to match today's rule that self-reported income never unlocks more than $60. (We haven't lost money on big loans; this is caution, not a loss) |
| Game, under ₱15k | Every counted repay spins and always wins | Spin +$1/+$2, capped at $5 | Same wheel, add a monthly dollar cap |
| Game, under ₱10k | Same as above | Wheel loses more often, $2 cap | Don't rig the odds. The monthly cap does the same job without a loss |
| Vouchers | ₱50 food vouchers: first on-time repay, tiers, 3 and 5 on-time streaks, Moo-Spin | Remove | Remove. Replace each with a small limit win inside the ceiling and the monthly cap |

### Open decisions for George
1. ₱10–15k: +$5 steps up to what cap?
2. Under ₱10k: is the +$2 a month automatic, or only in months with an on-time repay? (Suggest: only with an on-time repay.)
3. "Not students": are students under ₱10k rejected, or put on a different ladder?
4. The $5 cap for under ₱15k: per month, or in total?
5. Current borrowers under 22: keep or stop?
6. The 6 pending vouchers: send them before switching off? (Suggest yes.)

---

## 7. Plan for dropping vouchers

1. Send the 6 pending voucher claims.
2. Turn every voucher reward into a small limit win (+$1 to +$2), capped by the income ceiling and the monthly cap:
   - first on-time repay (₱50 now)
   - reaching a new tier
   - 3 and 5 on-time streaks (`repayReward.ts`, `voucherClaims.ts`)
   - Moo-Spin wheel prizes
   - Shark Chomp level 3, which gives a Moo-Spin now (already gives +$1 on a waiting Limit Spin)
3. Turn off the reminders about unclaimed vouchers (about 13 a day) and change the Messenger "REWARD" reply. Otherwise they keep advertising something we no longer offer.
4. Remove the voucher text from the app (dashboard rewards and streak cards), help, the FAQ and the bot.
5. Leave the Giftaway, Xoxoday and Bitrefill accounts unused. No new top-ups.

**Security:** a Giftaway API key and private key sit in plain text in the support inbox (an email dated 2026-10-28 in `widget_messages`). Ask Giftaway to cancel those keys, then delete that message.

---

## 8. What to watch in December

- Whether the early payers' 9 open loans ($185, due mid to late December) are paid on time.
- Whether the one overdue loan gets paid.
- Limit Spin: how many spins, whether spinners borrow again, and whether their next loan is paid on time.
- Shark Chomp plays (PostHog).
- Whether "why is my limit still $15?" messages go down.

---

## How these numbers were made

- **Loans:** `loans` where `funded_at is not null` and `is_test` is not true. Left out: refunded loans with nothing repaid (`refunded_at` set, `repaid_amount` = 0).
- **Paid:** `repayment_status = 'Paid'`. Paid time = `coalesce(repaid_at, offplatform_settled_at, updated_at)`; some Paid loans have no `repaid_at`.
- **Buckets:** late = paid more than 1 day after `due_date`. Early = paid less than 7 days after `funded_at`. Overdue = not Paid and past `due_date`.
- **Income:** `users.monthly_income` (sign-up answer). Proof of income: `income_documents` through `app_private.income_doc_monthly_php`.
- **Age:** `kyc_identities.date_of_birth`, at the date of the first loan.
- **Messages:** `messenger_contact_events.payload->last_message` and `widget_messages` (sender = visitor, email channel left out). Sorted by keyword match, English and Tagalog (limit/increase/taas/lakihan… and voucher/grab/gift/reward/pandesal…), then read by hand.
- **Games:** `limit_boost_spins`, `spins`, `spin_tickets`, `trust_point_events` (`level_cleared`).
- **Vouchers:** `voucher_claims`.
