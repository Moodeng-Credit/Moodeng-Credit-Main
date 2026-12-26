# Who is stuck, and on what

One function answers, for any person: which step they stand on, what blocks them, whose move it is and since when.
Admin → Stuck people and the daily Telegram post both read it, so they always say the same words. It only reads: nobody
is approved, turned down, held or messaged by it.

| Piece | Where |
|---|---|
| `app_private.person_stage(user)` | The answer for one person. |
| `app_private.stage_team_line(answer)` | The same answer as one sentence for the team. Pages and posts show it as it is. |
| `app_private.stuck_people_rows(days)` | Everyone who is not `active` and not `closed`. |
| `public.admin_stuck_people(days)` | The same rows, for admins and the service role. |
| `supabase/functions/_shared/stuckPeople.ts` | The Telegram post. |

Each row also carries the risk group's label and its first line of evidence (`docs/RISK_GROUPS.md`), for reading only.
It never changes the order, the step or who is listed, and it is empty when that function is missing or fails. The
Telegram post does not show it.

The rules it uses are not written again: papers come from the loan form's own check (`paper_states`), holds from
`loans.on_hold_reason`, "did they answer" follows New applicants. Change them there.

Admin → Pre-screenings, and its count on Home, read it too (`approvals/papersToDecide.ts`). Someone at `asked` whose
move it is does not wait for our yes or no for 7 days. After that they are back on that list, marked "no answer". When
this list cannot be read, everyone undecided is shown.

## One checklist per person

`public.admin_person_checklist(user)` puts everything about one person in one place: one answer (`ready`, `them`, `us`,
`system`, `no`) and one line each for ID, job, pay, money history, betting, other loans and bills, plus "To look at" when
something fits none of them. It writes no rule again: papers come from `paper_states`, the step from `person_stage`,
warnings from the grade and the red-flag check. It is shown only inside what was there already, in the place of separate
lines:

| Where | What it took the place of |
|---|---|
| The person page, under "Where they are now" | the "Waiting on them" word, which now follows the checklist |
| The Telegram pre-screening card, line "Checklist" (`_shared/personChecklist.ts`) | "Goals", "Still missing", "Not checked" |
| The borrower's own next step card on Home (`have` in `my_next_step`) | nothing: their own papers that are here or being checked join the list of what is missing. Never a warning, a reason or a score |

States of a line: `done`, `missing`, `checking` (our system reads it), `person` (somebody must look), `seen` (a person said
yes with it in front of them; what came in after that yes is `person` again), `later`, `none`.

**Papers first.** Right after the AI score, before any hold can stop the check, new people get one link for the papers that
are missing (`papersFirst` in `_shared/papersRule.ts`, switch `papers_rule`). Once per pre-screening. Not when a "no" is on
its way by itself (big health costs, no income), not for closed or approved accounts, and not for people the team asked
already. A score at or under the line: the questions come first, because they can end in a "no". When no question goes out,
a person decides, so the papers are asked for after all (`papersForLow`). At night in Manila (10 PM to 8 AM) nothing is
sent: the names of the papers are kept in `pre_screenings.asks._papers_morning` and the sweep sends the link from 8 AM
(`papersMorning`). A statement that prints a whole month but whose last pages were not sent counts only up to its last row
(`cutOf` in `_shared/statementRead.ts`). `papers_look` looks without asking. The chat then never asks for a paper on the link,
and someone who sent the papers is never turned down by the AI for silence in the chat: a person looks first.

## Steps

| Stage | Means | Whose move |
|---|---|---|
| `signup` | First questions not finished | them |
| `contact` | First questions done, or a Messenger code asked for, and Messenger or WhatsApp not connected | them |
| `interview_start` | Ready, never opened the interview | them |
| `interview_open` | Interview opened, not sent | them |
| `grading` | Sent, our AI has not graded it | our system, or us after 3 failed tries |
| `decision` | Graded, no yes or no yet. Or they answered a question we asked after our yes or no, and nobody has looked | us |
| `asked` | We asked something and wait for the answer | them, us when they say they cannot get any of it |
| `book_call` | Told to book a call. Says so when they booked one and the slot was given up, or the call was cancelled, and by whom | them |
| `call` | Call booked, missed, or done with no decision | nobody, them or us |
| `form` | Approved, no request sent, or the last one ran out after 7 days with no newer form and no call waiting | them |
| `papers` | A paper is missing on the form or on a held request | them, our system while the AI reads one, us when they say they cannot get any of what is missing (`paper_cannot_get`) or when the form does not let them send without us |
| `team_check` | Request sent and held for the team | us |
| `board` | On the board, not funded | us |
| `active` | A loan is out and no request waits, or nothing to do. Not on the list. | nobody |
| `closed` | Turned down, not a fit, blocked, or told "not yet" until a day. Not on the list. | nobody |

The blocker codes, and where each hold reason goes, are listed at the top of
`supabase/migrations/20261225219000_stuck_people.sql`. A hold reason nobody has listed reads "held: <reason>, a person
must look". It is never called "on the board".

## Since when

- **Our yes or no**: from the first moment the team could decide. A new grade does not restart the wait.
- **An answer to us**: from the day they sent it. A second answer after "ask again" counts as not looked at. It stays our
  move until somebody looks, whatever its age. A yes, a no or a loan funded after we asked settles it.
- **A paper they cannot get**: from the day they said so for the last one still missing.
- **A request that ran out**: from the day it ran out. It is never called "on the board" or "held" after 7 days. The
  sentence says what it was waiting for when it was held.
- **A slot given up, or a call cancelled**: from that day. Read from the call request and from the booking log
  (`call_events`), the newer one counts. The log does not note a cancel: then it only says the booked call was cancelled.
- **The Messenger step**: from the last first question, or from the code they asked for when those are empty.

"Never opened the loan form" is only said about people approved since Nov 19, 2026: forms are saved since late Nov 18.
Before that it says "no loan request on record".

## What it reads when it is there

These come from other changes. Missing or failing, the list works without them.

- `paper_cant_says`: "They say they cannot get: electric bill." Their own words are in `detail.cannot_get_why`, never in
  the sentence. It counts as long as the paper reminders count it: 7 days, or since the link went out. When it is every
  missing paper, the reminders stop and it is our move.
- `paper_nudges`: when the last reminder about papers went out, or that it reached nobody.
- `app_private.signup_stuck`: where the app saw them stop ("Stopped at: the photo at work"), a camera problem, why
  Messenger is not connected, and that notifications are blocked. Labels only, never its raw `detail`.
- `signup_email_nudges`: when the sign-up email went out, or that it reached nobody.

"Messenger help was sent or tried" is our alert for people who did not finish connecting Messenger. It saves only the
moment, not whether it arrived, so it never counts as "last told".

## "To look at"

The warnings of our own check can quote what someone typed, an illness or another borrower's username. So a warning is
never shown as it is. `app_private.stage_flag_words` knows how each kind starts and gives a fixed phrase of ours, like
"borrowing to repay other loans". Anything about health, and any kind it does not know, is "a warning on their page". A new
kind of warning gets a line there.

## Betting questions

While our AI asks an applicant about betting (`docs/GAMBLING_CHECKS.md`, "The goal"), `person_stage` gives `detail.betting`
(`state`, `total`, `answered`, `open`) and the line says how many are answered and which are open. Asked and no answer yet =
their move (`ai_question_open`). When we stopped asking = our move (`team_decision`). A newer "Ask them" link goes first.

## Who is on the list

**On the page and on Home: only people who stopped in the last 7 days, newest first** (George, 2026-12-25). It goes by
when they stopped ("Waiting 4 h"), not by when they joined. The rule is `onList` in `src/app/admin/stuck/stuckModel.ts`.
The database still returns everyone below: the person page, Pre-screenings and the daily post read them too, so someone
older than 7 days is off this page but not lost.

What the database returns:

- Everyone who joined in the last 45 days.
- Whatever their join date: an open request (any hold), one that ran out in the last 45 days, a loan form never sent, an approval never used, a call
  booked or never decided, an answer to us nobody has looked at.
- Older people with a call missed, given up or cancelled, an interview or a question of ours in the last 45 days.
- An open request shows even when they also have a loan out. An old form or a request that ran out does not.
- Someone turned down is back on it only when we asked them something after that and they answered.
- Not on it: test accounts, the team, lenders, affiliates, and the Indonesia track (it has its own steps).

## The daily post

Every day at 09:10 Bangkok (cron `stuck-people-daily`), to the pre-screening Telegram group. First the people who wait
for us, longest first. Then how many wait on each step of theirs, with the three longest. Then what our own system still
has to finish.

- See it without sending: `kyc-cross-check {"stuck_people": "post", "dry": true}`.
- Send it now by hand: `{"stuck_people": "post"}`. The cron adds `"daily": true`, which posts once a day.
- Switch: `telegram_bot_settings.stuck_post`. The migration sets it to `off`. Set it to `on` once Admin → Stuck people is
  live, because the post sends the team there. Running the migration again does not change it.
- Another chat: `telegram_bot_settings.stuck_post_chat_id`.

## Also read by the Requests page

`app_private.request_stuck` gives Admin → Requests and the person page the same line for someone with a loan form who is not approved to borrow yet. A yes for a call then says "No call booked yet" on their move, never "decide on their page first".

## Tests

- `supabase/tests/stuck_people.sh`: made-up people on a throwaway local Postgres.
- `supabase/functions/_shared/stuckPeople.test.ts`: the post and its door.

## Stopped in the middle of sign-up

Someone who sent a paper or answers and stopped before the end often thinks they only wait for us. Two things help:

- `/documents`, after a send: while the sign-up is open it says "not finished yet" with a button back, never "you don't need to do anything".
- `public.unfinished_signup_due` + `_shared/unfinishedSignup.ts` (every 10 minutes, `loan-access {"unfinished_signup": true}`): 20 minutes after they went quiet, one message that names what is missing; a second one 6 hours later, by day. Never while a proof link is open. Switch `unfinished_signup_nudge` = on. Dry look: `select public.unfinished_signup_due(true);`
