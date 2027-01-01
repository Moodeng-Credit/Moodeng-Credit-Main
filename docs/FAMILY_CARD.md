# Your family

Who somebody supports, and what that costs a month. Without it the money left each month is wrong (Emma and George, 2026-12-29). It is there to understand the budget and to ask kindly on the call. It never approves, rejects, grades or changes a limit.

## What they see

Two short screens of taps over the loan form (`FamilyPeopleStep.tsx`, words in `familyPeopleCopy.ts`, five languages):

1. **At home**: kids, partner, parents, other family, or just me. Then who else pays for the home, and how much of it.
2. **Each month**: school, and money sent to family who live somewhere else. "Not sure" is an answer.

Nobody is asked what a person at home costs. `moodeng.app/family` opens the card by itself, with their answer in it.

Asked once: "About you" asks kids and other people as two numbers, the interview says them back, and this card opens with them: the kids filled in, and "Just me" picked when both were zero. Its school question says back how many she said are in school, and opens on "None" when that was none. With the switch on, the older two-tap family card and "Do you send money to family?" on Your pay are left out. Somebody paid in another currency is still asked the last one, in that currency.

A change is kept: when the card gives other numbers than they had said before, the earlier ones go to `users.family_before` (kids, others, when), oldest first, and the team gets "Has something changed at home?" among the things to ask. Not shown in the Indonesia market (its amounts are pesos).

## The sum (`householdBudget.ts`)

- Basics are a range: ₱1,900 to ₱3,000 for the first person at home, 70% of that for each further one. The helper's share (a little 25%, about half 50%, most 75%) comes off both ends, and neither end goes under one person's.
- People somewhere else: only the money sent to them, not the basics as well.
- School comes off with the bills.
- "Not sure" about money sent: the amount on "Your pay" is used if it is larger than what they know here. Without one, neither "Left after bills" nor "Left after basics" is worked out, and both say why. The same when they were not sure about school.
- No answer on this card: the sum is the same as before it.

## What the team sees

A row "Family" on the call sheet, not one of the things to cover. Opened: the total, who is at home, who is somewhere else, and at most two things to ask (`familyView.ts`). "In their history" shows only for people they named as family themselves: a history never says who a person is.

## Going live

1. Run `20270103123000_family_people.sql`.
2. Merge the page.
3. Set `telegram_bot_settings.family_people` to `on`. Everybody without this answer then sees the card once, at the loan form.

A later `admin_user_dossier` has to keep `family`, `family_at` and `family_before`.

Tests: `familyPeople.test.ts`, `familyPeopleStep.test.ts`, `supabase/tests/family_people.sh`.
