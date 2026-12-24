# Risk groups

One plain group per person, with the evidence behind it, for our team to read.
Function: `app_private.person_risk_group(user_id)` (migration `20261225214000_person_risk_group.sql`).
This repo is public, so there are no counts about our borrowers here. The measured numbers are kept outside the repo.

## It decides nothing

It is a label. It must never feed an automatic yes, no, hold, limit, due date, reminder or message, and never become a
number or a colour for a person. No trigger, cron job, edge function or borrower screen may branch on it. A person on our
team reads the evidence and decides.

**It is a way to sort what we know, not a forecast of who pays back.** Our own past loans are too
few to tell "Pay proven on papers" and "Pay not proven yet" apart (see below).

## What it returns

```json
{ "group": "pay_proven", "label": "Pay proven on papers",
  "evidence": ["1 loan repaid on time", "Joined Nov 1, 2026", "Payslip pay ₱12,345 landed in GCash on Dec 9"],
  "missing": ["No electric bill"] }
```

At most 8 evidence lines and 5 missing lines. The line that put them in the group comes first for the first two groups.

## The six groups (first match wins)

| Key | Label | What it needs | Backed by our loans? |
|---|---|---|---|
| `owes_late` | Late or not repaid | A loan past its due day (the day is over where they live), or one our team closed, wrote down or marked as a scam that they did not pay | A plain fact about today. How such people do on a next loan: not known, no such loan is due yet |
| `look_first` | Look first | Betting found, another lender found, a paper in another name, or a loan repaid more than 7 days late | No. Sensible only: almost no past loan had such a find known when it was funded |
| `repaid_2plus` | Repaid 2 or more loans | Two or more loans fully repaid by them | Weak, and almost only people who joined before November |
| `pay_proven` | Pay proven on papers | `has_income_proof` (the limit ladder's own test) resting on more than a weak money history, or the payslip's pay seen landing in a history in the last 90 days | No. Sensible only: too few loans to tell if it helps |
| `pay_unproven` | Pay not proven yet | They told us an income, sent the interview or a paper, or have one loan with us, and nothing above | No |
| `not_enough` | Not enough to say | None of that yet, or their loans could not be read just now | Not a risk group: nothing is known |

Details that matter:

- A loan our team closed (`refunded_at` set, `repaid_at` empty) is **not** repaid, even though it shows as Paid. It stays
  under "Late or not repaid" until the old-loan plan has paid it off, and the line says so. Some of these people say they
  paid someone else instead of us: read the line, not only the label.
- A closed loan that they settled with us another way, outside the app and with no old-loan plan, is its own kind. It gets
  a line with both days, does not put them under "Late or not repaid", and does not count as repaid on time either.
- Left out: test loans, a loan we cancelled within 3 days of funding, a loan marked "separate" (a line says so), and a
  closed loan that was replaced by a new loan of the same person (funded the moment the old one was closed).
- A loan paid in parts with more than one part still to pay reads "Loan $34.10 left, a part due Dec 9: 4 days late": the
  amount is all that is left, the day is the next part's. With only the last part to pay it reads like any other loan.
- A closed or blocked account (`account_status` blocked or banned, or `blocked_for_good_at` set) gets the line "Account
  closed", first or right after the line that put them in the group. The group itself does not change.
- A loan paid in parts, with one part late but all of it in by the last due day, says "one part was late", with no number
  of days.
- "On time" uses the due date as it stands now, so a loan repaid inside extra days we gave counts as on time here.
- A find that a person on our team already passed is left out where the existing check does so. A small bet still puts
  someone under "Look first": that means look, not no.
- "Says they earn" is only what they told us. A band we placed them in is written "Our income band for them".
- "Electric bill sent" follows the papers rule's own test: readable, and sent on the electric row or from an electric
  company. Any other bill is "A bill sent", and "No electric bill" stays. An electric bill sent at sign-up is said as that,
  because the papers rule asks for it again.
- "No payslip read" and "No bank or e-wallet history" mean none was read anywhere in 90 days: Documents page, sign-up,
  proof link or money history.
- A payslip our team turned down or asked for again is not "read", and a pay landing that rests on it does not make "Pay
  proven". The line says which of the two it was. `has_income_proof` itself was not changed.
- "Turned down" is only said when our team declined the paper. A paper that was read and sent back is "asked for again", and
  a photo that failed is only "could not be read". Each paper is in one line.
- A weak money history (short, or no regular pay in it: the ones `limit_ceiling` calls `weak_proof`) does not prove pay on
  its own. It is still shown, with "short history" or "no regular pay in it" on the line. When a read that is not weak
  exists too, that one is shown and the pay counts as proven.
- The monthly pay shown is otherwise the figure the limit ladder picks (`limit_ceiling`). It can differ when the ladder
  used a weak history and a better read exists.
- A payslip that does not prove the pay is shown with what is wrong with it: "not confirmed yet", or its worst red flag in
  fixed words of ours. The flag's own text is never shown. The payslip whose pay landed does not say "not confirmed yet".
- Where the pay landed is said only as a bank or wallet name we know, else "their account": the name on a history is copied
  from the paper and can hold an account number.
- When it is not clear if the pay arrived, `missing` gives the reason in our own words. The landing's own text is not
  shown, because it can repeat the account typed on a payslip.
- Days are Manila days. A loan's days are those of the place they live.
- "Joined" is always shown, because the join date is the clearest difference in our own numbers.
- If the loans, the pay or the finds cannot be read, `missing` says so, and without the loans there is no group. This is not
  a promise for every read. `lending_apps_seen` answers "none" when it breaks, and nothing here can tell that apart from
  a clean history. Other code uses it that way, so it was not changed.

## What our past loans say, and how little it is

The groups were laid over our past loans whose due day was over, as each person stood on the day the loan was funded.

- There are **too few loans to tell "Pay proven on papers" and "Pay not proven yet" apart**. That does not show that proven
  pay helps, and it does not show that it does not.
- People with 2 or more repaid loans did better, but almost all of them joined before November 2026, so the group and the
  join date cannot be pulled apart. **Never use an older rate as a forecast for a new person.**
- The tests, outcomes and cut points were written down before the outcomes were opened. Pay said, payday, loan length, the
  reason, job type, push messages, the fraud band and the AI scores were each compared as well. None gave a result to build
  on: too thin, nothing, or only seen once in the same loans that suggested it. With that many comparisons one or two
  separate by luck.

### Where this differs from the plan written first

The plan had a draft of the groups. These were changed **after** seeing the results, so they are choices, not findings:

- "Returning, paid on time" became "Repaid 2 or more loans": one repaid loan did not make a new person's second loan safe.
- "Returning, was late" is gone. A slip of up to 7 days is only an evidence line, since those people did no worse.
- "New" is gone from the two pay groups, so someone with one repaid loan is in them too.
- "Pay only said" became "Pay not proven yet", because some of them did send a payslip that is not confirmed.

### What our loans cannot tell us

- Whether betting, other lenders, a paper in another name, an electric bill or pay seen landing in a history matter: those
  checks are newer than almost all of the loans.
- Whether a group forecasts anything. The groups of the loans that were open and not yet due were saved on 2026-12-25, with
  the comparison to make (pay proven against pay not proven) fixed in advance. Check in the middle of February 2027. Even
  that will only be a hint.
- How the people we turned down would have done.

## The systems that were already there

This is not a tenth score. It repeats what the existing checks hold, as one line. **Proposed:** the team reads this line
first, in place of the headline words of the three marked "replaced as the first line". Nothing was removed or changed:
that is a choice for George, and all of them stay as detail.

| System | Uses | Shown | Decides something by itself? | With this group |
|---|---|---|---|---|
| Sign-up score 0 to 100 (`pre_screenings.score`, `verdict`, `repay_chance`) | Interview videos, answers, papers | Sign-up card, admin Pre-screening | **Yes**: from the bar (`prescreen_auto_good_at`) with no red flag, the sign-up is passed; under the ask bar the AI asks more | Detail |
| Income tiers g1 to g5 (`interview_tier`, `interview_band`, `interview_proven_php`, `users.monthly_income`) | Pay said and pay shown on papers | Tier panel, admin | **Yes**: the limit ladder reads the tier | Detail. `has_income_proof` is reused here |
| New applicants (`_shared/newApplicants.ts`) | How much is proven, what is open | Admin page and the 09:00 post | No, order only | Stays, for ordering one day's sign-ups |
| Risk verdict go / careful / stop (`_shared/riskVerdict.ts`) | Papers, links between accounts, loans | Call reminder, request card, Fund window | No. A stop asks for a tick in the Fund window | **Replaced as the first line.** Stays in the Fund window with its reasons |
| Scorecard go / careful / stop (`scorecardModel.ts`, `borrower_scorecards`) | Its own "musts" | Scorecard, user directory | No | **Replaced as the first line** |
| Fraud score band (`compute_risk_score`, `current_risk_band`) | Accounts, devices, behaviour | Person page | No live database function acts on it | **Replaced as the first line.** Stays as the fraud check |
| AI borrower review lend / careful / hold | Everything we hold | Fund window, tier panel | No | Detail |
| Five goals (`_shared/goalCheck.ts`) | Interview evidence, quoted | Sign-up card | Only through the sign-up score | Detail |
| Forecast groups and "Contact first" (`moneyForecastModel.ts`, `comingDueModel.ts`) | Join date, days to the due day | Admin Home | No, order only | Stay: they are about money and who to contact, not about a person |

There is also a mule-risk prototype (migration `20260819000200`) that is marked "NOT auto-applied". Credit tracks
(`users.cs`) and the limit ladder do set limits. They are not touched and must never read this group.

### They disagree with each other today

Many people have an "ok" from one of these views and a "stop" from another at the same time, also among those approved to
borrow. The most common clash is fraud band "Low" with scorecard "stop". They ask different questions (is this a cheat / is
everything shown), but both read as "the risk". Several turn to "stop" only after someone is late, so agreeing with a late
loan is no proof that they saw it coming.

## How it was checked

- Rehearsed on live in a block that always rolls back, for everyone who joined in the last 60 days or has an open loan:
  nobody without a group. After each review the versions before and after ran on the same people minutes apart, and every
  change of group was looked at.
- The pay shown was compared with `limit_ceiling` for everyone it gives a figure for. The only differences are people whose
  weak history gave way to a better read.
- `supabase/tests/person_risk_group.test.sql`, on a throwaway database: 112 of 112. The people and every amount and date in
  it are invented. The paper helpers are small stand-ins there; the real ones ran in the rehearsal.
- Not checked: whether our team finds the lines useful. No screen shows them yet.
