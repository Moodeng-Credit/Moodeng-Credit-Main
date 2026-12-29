# Who is stuck, and on what

One function answers, for any person: which step they stand on, what blocks them, whose move it is and since when.
Admin → Stuck people and the daily Telegram post both read it, so they always say the same words. It only reads: nobody
is approved, turned down, held or messaged by it. The one thing on the page that messages a person is the button "Send an
update", after somebody on the team has read the words.

| Piece | Where |
|---|---|
| `app_private.person_stage(user)` | The answer for one person. |
| `app_private.stage_team_line(answer)` | The same answer as one sentence for the team. Pages and posts show it as it is. |
| `app_private.stuck_missing_line(user, answer)` | What is missing from them, what waits for us and what nobody asked for yet, as one sentence. |
| `app_private.stuck_chat_line(user)` | What their Messenger chat says, as one sentence. |
| `app_private.stuck_rows(days, users, what)` | **The one text of the list**: everyone who is not `active` and not `closed`. `what` = how much of each row: `step`, `row`, `list` or `page`. A change to who is listed, or to a row, goes here. |
| `app_private.stuck_people_rows(days)` | `stuck_rows` with `list`. |
| `public.admin_stuck_people(days)` | The same rows, for admins and the service role. For the Telegram posts, Home's cards and an older page. |
| `public.admin_stuck_page(days)` | The same rows with the facts for the dots in them (`path`). For Admin → Stuck people. |
| `public.admin_people_standing(users)` | Only the step and its sentence, only for these people (at most 400). For the menu on every admin page. |
| `public.admin_stuck_now(fresh)`, `public.admin_stuck_saved()` | The page's own: `admin_stuck_page`, kept for the next look, and the one kept last. |
| `public.admin_stuck_person(user)` | One person's whole row, without the risk group. For the person page. |
| `supabase/functions/_shared/stuckPeople.ts` | The Telegram post. |

Each row also carries the risk group's label and its first line of evidence (`docs/RISK_GROUPS.md`), for reading only.
Since `20261229110000` it is worked out only for who is read: they stopped in the last 8 days, or wait for our yes or no however
long ago (Claude's notes in `_shared/closeBoard.ts` name it for them too). For everybody else `risk` is there and empty.
It never changes the order, the step or who is listed, and it is empty when that function is missing or fails. The
Telegram post does not show it.

The rules it uses are not written again: papers come from the loan form's own check (`paper_states`), holds from
`loans.on_hold_reason`, "did they answer" follows New applicants. Change them there.

Admin → Pre-screenings, and its count on Home and in the menu, use it too (`approvals/papersToDecide.ts`). Someone at `asked` whose
move it is does not wait for our yes or no for 7 days. After that they are back on that list, marked "no answer". When
this cannot be read, everyone undecided is shown.

**Only the page itself, Home's cards and the Telegram posts read the whole list.** The menu stands on every admin page, so it asks
where the few people stand whose interview waits for a yes or no (`loadStandings`), and the person page asks for its one person
(`loadStuckPerson`, both in `stuck/stuckApi.ts`). Same rules, same words: `app_private.stuck_rows(days, users, what)`
(`20261229100000`). Somebody who is not on the list has no answer there either. An answer is kept for 10 minutes, a yes or no made
on the page drops it, and a copy of the whole list that is here already is used first. A database without these two functions still
works: the pages then read the whole list, as before.

## What is missing, and what their chat says

Every row that stopped in the last 8 days also carries two sentences, made in the database (20261227140000):

- `missing`, from the loan form's own papers check. Three kinds, because they mean different work: **Missing from them** (we asked,
  it is not here, or what came does not work: locked, a different paper, too short), **For us to look at** (it is here), and
  **Not asked for yet** (the loan form will want it, nobody asked). A person who did not confirm or has not booked a call also misses
  "a time for the video call". Nothing for a step whose sentence already names the papers.
- `chat`, from their Messenger chat. Every 10 minutes (cron `stuck-chats-10min`, kyc-cross-check `{"stuck_people": "read"}`,
  `_shared/stuckChats.ts`) the chats with something new are read from both sides, once they are quiet for 10 minutes. The AI only picks
  one problem and what we last asked for from closed lists of codes, and points at the line; code checks that the line is there and who
  wrote it. The sentence is made from the codes: no quote, no health, no warning can get into it. A new code = the lists in
  `stuckChats.ts`, the checks on `public.stuck_chats` and the words in `app_private.stuck_chat_words`.

Neither changes the step, whose move it is, or who is listed, and nobody is messaged.

Telegram: the 09:10 post shows both lines under each person who waits for us, and a second post names everyone past the interview
who has to do something, with what is missing. From 8 AM to 10 PM Bangkok a short notice also goes out when somebody waits 30 minutes
for an answer in the chat, or sent a file that does not work: once for each message and each time they sent files.

Switches (`telegram_bot_settings`): `stuck_chats` (reading), `stuck_chats_notice` (the notice). To try it on some people without saving
or sending anything: `{"stuck_people": "read", "dry": true, "ids": ["<user id>"]}`.

### As buttons, and how many

Every thing that is open is a button under the sentence (`stuck/MissingItems.tsx`): **red** = they still have to send or do it,
**yellow** = one of us, **pale** = our AI reads it or nobody asked yet. A tap says what came and why it does not count, what does
count, and what to do. The red dots open the same. One rule for the page and for Telegram: `openItems` in
`_shared/stuckItems.ts`. Papers come from `gaps` on each row (`person_gaps`, the same data the sentence is made from), other steps
from the dots. The words are in `stuck/itemWords.ts`. "2 things missing" counts only the red ones.

## The queue on Telegram, every 6 hours

6 AM, 12 PM, 6 PM and 12 AM Bangkok, sent by `close-people` together with the cards on Home (`_shared/queuePost.ts`): who got stuck
in the last 48 hours, who needs us and for what, whose papers nobody has looked at yet while they do their next step, and how many
things everybody else still misses. One line counts everyone graded without a yes or no, also who looks like a no. In the pre-screening group
(`queue_post_chat_id` sends it elsewhere). Switch `queue_post`; `queue_post_last` = the last one sent, so none goes out twice.
Only the text: `close-people {"run": "queue", "dry": true}`. The daily post of 09:10 stays: it has the whole 7 days.

## A loan request that waits for us

`app_private.tell_requests_waiting()` (`20261228010000`, job `requests-waiting-10min`): a request that is our move
(`app_private.requests_waiting()`: held for our check, or stuck in our own software for an hour) is named in the team group after 15
minutes, and again every 3 hours from 8 AM to 10 PM Bangkok until it is decided. One post for all of them. A request on the board
is not in it: that one waits for a lender. Switch `requests_waiting`, other chat `requests_waiting_chat_id`. Only the text:
`select app_private.tell_requests_waiting(true);`. On Admin the same requests stand in a red strip on top of every page
(`home/RequestsWaiting.tsx`, the count of Home) and as "(1)" in the browser tab.

## The line of dots

George, 2026-12-27: "a line with dots on it, and each dot's a different color, and each dot is labeled". Eleven dots, one
for each part of the way to a loan: Signed up, Messenger, Interview, Payslip, GCash or bank, Bills, Our yes, Call, ID,
Request, Funded. On Admin → Stuck people and on the person page.

| Piece | Where |
|---|---|
| `public.admin_people_paths(users)` | The facts, up to 400 people a call. No new rule: the step from `person_stage`, papers from `person_papers`. |
| `personPath` in `_shared/personPath.ts` | Facts to dots. The browser and the update both use it. |
| `stuck/PathLine.tsx`, `bento/path.css` | How it looks. |

A dot is `done` (filled, tick), `missing` (red, "!"), `checking` (clock), `person` (eye: one of us has to look), `later`
(small, not asked yet) or `none` (not needed, not counted). The big dot is where they stand; the time under it is
how long. Payslip = the payslips and where the pay lands. Bills = every other paper. Before the interview is sent nobody is
behind with papers, except with one that came in and did not count.

**Who comes first**: "Closest to a loan" (fewest dots left, then who waits longest), "Waiting longest" or "Newest". The
line on top counts how many people stand on each dot; a tap shows only them (`/admin/stuck?step=payslip`).

When the dots cannot be read, the page says so and the list stays.

**The dots come with the list** (`20261229110000`, `stuck/stuckApi.ts`). `admin_stuck_page` works out where somebody stands and
reads their papers once, for the row and for the dots. It gives dots to who is on the page: not to who stopped long ago, and not to
who is off it because they did not answer our check-in. After "Send an update" only that person's dots are read again.

**The page opens with the last answer** (`20261229130000`; George, 2026-12-29: "11 seconds is way too long"). `admin_stuck_now` works
the list out and keeps it in `app_private.stuck_saved` (one row, written over each time). The next time somebody opens the page,
`admin_stuck_saved` gives that one at once, and the page says "From 40 min ago. The newest is on its way." The new one takes its place
by itself a few seconds later; somebody who already reads a person keeps them in the same spot.

- Nothing runs by itself: only an admin who opens the page makes a new answer. One from over a day ago is not shown.
- Who got a yes or a no, had their call marked, was asked for papers or was written to since the last answer is never shown as they were:
  the last 8 are read again, more than that are left out until the new answer. A new kind of decision goes into `v_changed` in
  `admin_stuck_saved`.
- Refresh, and the first look after a decision or an update, always get an answer worked out after that moment (`p_fresh`). Two people
  who open the page together share one.
- The last answer is only for this page's screen (`savedAt` in `stuck/stuckApi.ts`): no menu count, no other page and no post uses it.
- `index.html` asks for it while the app still downloads.

**Somebody without dots, or a database without `admin_stuck_page`:** the page shows everybody at once and asks for the dots that
are not there (`admin_people_paths`), 15 people a call and two calls at once, the people on screen first. Pale dots
stand where they will be. Until everybody has theirs:

- "Closest to a loan" and "Where they stand" need all of them, so they say they are still loading. Who waits longest is on top.
- "Send an update" waits for that person's own dots.
- Somebody who already scrolled, opened a person or tapped something keeps their order. A button puts the closest first.
- Refresh keeps the last answer on screen until the new one is complete.

## "Send an update"

A button on every row we can reach, and on the person page. It opens the words first: what is done, what we are checking
and the one next thing, in English or Filipino. The team can change them. Nothing is sent before "Send it", and nothing
scheduled ever calls it.

- The words: `_shared/personUpdate.ts`. The step is the one on their own Home card (`my_next_step`, asked as them through
  `person_update_look`), so it can never say more than that card: no reason, no warning, no score, no promise of a loan.
  Betting, a promise to sign and health papers are not named. A step it does not know, or a hidden hold: nothing to send.
- Someone who still owes a paper gets it named, with a button to send it, as on their Home card (next part). Only when
  something they sent waits for our team as well, nothing goes out: "nothing to do now" would be wrong, and so would
  asking again. The box names the paper (`papers_first`).
- The way: Messenger, up to 7 days after they last wrote, together with a notification. No Messenger: email with the
  whole text (`_shared/personUpdateSend.ts`, function `person-update`, admins only, with their authenticator code).
- Once in 12 hours per person, whoever presses it (`person_update_claim`). One that reached nobody can be tried again.
  Every one is kept in `person_updates`: the words, who pressed, which way took it. If they moved on while the window was
  open, nothing is sent and the new words are shown.

## "Get unstuck with Claude"

George, 2026-12-27: "a button that connects back to Claude, adds a prompt and pushes Claude to figure things out to get them
unstuck, tell the user what's going on, ask about the documents, check over the documents". On every row, in the opened row and
on the person page (`stuck/UnstickLink.tsx`). Only for an admin whose folder is in `telegram_bot_settings.claude_folders`, and
not on a phone: it opens Claude on that computer.

- The link (`claudeLink` in `close/closeApi.ts`) holds the person's id and what to do, never a name. The Claude app fills it in and
  the admin presses send. No timer and no script opens it. The link in "Ask" on the Home cards is the same one.
- How Claude works stands in `.claude/skills/get-unstuck/SKILL.md` on that computer, never in this repository. It looks first at whose
  move it is, uses what the Claude batch already read (`claude_reads`) before it opens a paper again, and ends with one message to
  the person or one decision for the team.
- It decides nothing, and a message goes out only after a yes to the exact words.

## Their Home card when a paper is missing

While our team decides, the borrower's card said "Nothing to do now", also to people whose payslip or history never came.
Since `20261227110000_card_owed_papers.sql`, `my_next_step` turns `reading`, `call_done` and `call_over` into `answer` then:
"We need 2 things from you", the papers by name, what we have already, and one button.

- Which papers: `app_private.owed_papers`, from `person_papers` (the loan form's own check). Not while something they sent
  on a link waits for our team, not a paper they told us in the last 90 days they can't get, and not while our AI still
  reads the interview (the papers rule asks by itself right after).
- The button goes to `moodeng.app/papers`. It calls `public.open_my_papers()`, which makes one proof link for all of them
  (created by "Papers rule") and opens it. A second tap opens the same link. Nobody is messaged, and the papers rule does
  not message them about these papers again. From then on they stand at "asked".
- Our team already sent them a link: the page puts what is still missing on that link and opens it
  (`20261227220000_papers_page_asks_all.sql`), never a second link. What the team asked stays first. Left as they are: links
  about betting, a promise, an agent's proof or only our own question, someone we said no to, and someone whose request waits.
  A link opened straight from the chat asks only what the team picked.
- Another paper than we asked for (payslips where we asked for the history): still missing, their turn, also while the rest of
  that link waits for our team (`20261227230000_wrong_paper_still_missing.sql`, blocker `wrong_paper`). Only when the AI's own
  copy of every file says so (`app_private.link_paper_is_another`, on `document_scans.doc_type`, never on the words of a
  read). A file nobody read, one that can't be read, or a note they wrote with it: it stays with the team. They are told by
  the card and by the check on quiet applications. Tests: `supabase/tests/wrong_paper.sh`.
- PostHog: `next_step_shown` / `next_step_tap` with blocker `paper_missing`.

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

**The betting line** says "none seen" only when a whole month is here, every paper was checked for betting and none was found.
Betting found after a yes goes by the time, not the day. Betting our second look at their photos found is said too, and so
is betting a person let them go on with ("found before"). Tests: `supabase/tests/betting_line.sh`.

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
Where the list also holds other questions ("The top of the ranking" below), the line says "questions", not "betting questions".

## Who is on the list

**On the page and on Home: only people who stopped in the last 7 days** (George, 2026-12-25; the order since 2026-12-27
is "Who comes first" above), **and everyone graded who still has no yes or no from us, however long ago** (`waitsForYesNo`). It goes by when they stopped ("Waiting 4 h"), not by when they joined. The rule is `onList` in `_shared/stuckList.ts`.
The database still returns everyone below: the person page, Pre-screenings and the daily post need them too, so someone
older than 7 days is off this page but not lost.

**The box on Home**, "Who is close to a loan", has its own page: `docs/CLOSE_TO_A_LOAN.md`. It keeps the list "New since
yesterday" (George, 2026-12-27: "quite a lot of new people from today and yesterday not there").

**Slow, or "Couldn't load this list":** the list takes 3 to 4 seconds on its own, longer when a page asks for much at the
same moment, and with the dots in it about 1 second more on the test database (expected about 2 on live). `admin_stuck_people`, `admin_stuck_page`, `admin_stuck_now`, `admin_people_paths` and the two
for a few people may take 25 seconds, not the usual 8 (`statement_timeout` on the function, `20261227190000`): a later `create or replace` of them must keep it. Never time the whole list again and again on
the live database: it slows everything down, borrowers too.

**The bottom of the ranking** (George, 2026-12-27: "remove people who are on the bottom if no answer after 1 day from them if we
offer a check in"). Somebody who has not sent the interview leaves the list, the counts, Home and the daily post when we checked
in and they did nothing for 24 hours (`quietAtBottom` in `_shared/stuckList.ts`).

- Checked in = a reminder or a question of ours that reached them, or somebody of the team who wrote in their chat, after the
  last thing they did. The database gives the time as `check_in_at` (`app_private.check_in_at`). When the team writes, the day
  starts again. Nobody checked in = they stay.
- They asked us something on Messenger that nobody answered (`app_private.stuck_chat_waits`) = our turn, so they stay too, whatever
  reminder went out since (`20261227200000`).
- They are not lost: "No answer for over a day" under the list names them, the daily post says how many, and a link to one
  of them says why they are not there.
- Nothing is decided and nobody gets a message because of it. The next thing they do puts them back by itself.
- Past the interview nobody drops off this way: there a paper or a call is missing, and that is ours to chase.
- All our reminders are in one place, `app_private.our_reminders`: a new automatic reminder needs a line there. The check on
  quiet applications counts with the same list.

**The top of the ranking** (same day: "for people on the top, have the AI work harder to see if they satisfy our goal ...
otherwise keep asking and waiting for answers and documentation"). Enough = every question about betting is answered, the
other open questions are answered, and the papers are here. The betting questions and the papers were asked for before. New:
what our own check left open is now asked too, on Messenger, until it is answered (`_shared/moreQuestions.ts`):

| Our check wrote | We ask |
| --- | --- |
| pays other lending apps now, or borrowing to repay other loans | which loans, how much is left, when is the last payment |
| money doesn't fit them (and it is not about betting) | where the extra money comes from |
| doesn't need a small loan | what they need this loan for |
| not clear yet, ask: ... | that question, when it is plain and says nothing we suspect |

- One list with the betting questions (`public.betting_goals`, matter `more`), so one limit: at most 3 questions in a message, at
  most 3 messages. How it reads and asks: `docs/GAMBLING_CHECKS.md`, "The goal".
- What they already told us, in the interview or in the chat, counts. Then nothing is asked.
- Only people graded in the last 7 days who wait for our yes or no. The automatic follow-up goes first (3 hours), a papers link
  goes first (12 hours), and it waits while the team is in the chat. When somebody of the team wrote last and has no answer
  yet, their message goes first: we ask only after the person wrote back. Not somebody who looks like a no, not somebody held for
  betting, not while a question of the team waits for them.
- A made-up paper, a paper in another name and anything about health are never asked by the AI. A person looks.
- It never says yes or no. The team gets one post when all is said, or when we stop asking.

Switch: `telegram_bot_settings.goal_questions_since` = a time; only people graded after it. No row = off. Look without doing
anything: `messenger-stuck-alerts {"betting_goal": true, "dry": true, "ids": ["<pre-screening id>"]}` (with the switch off it
finds only people who also have a betting question). Migration:
`20261227191000_ranking_focus.sql`. Tests: `supabase/tests/ranking_focus.sh`, `_shared/moreQuestions.test.ts`.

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

`supabase/tests/stuck_what_is_missing.sh` for what is missing and the chat lines; `supabase/tests/waiting_requests.sh` for the requests that wait for us; `_shared/queuePost.test.ts` for the buttons' rule and the queue post; `_shared/stuckChats.test.ts` for the reader.

- `supabase/tests/stuck_people.sh`: made-up people on a throwaway local Postgres.
- `supabase/tests/people_standing.sh`: the answers for a few people are the same as the list, row by row. `src/test/standings.test.ts`: who asks for whom, and how long an answer is kept.
- `supabase/functions/_shared/stuckPeople.test.ts`: the post and its door.
- `supabase/tests/stuck_list_once.sh`: the list and the dots against the texts of before, row by row, and the way back. `src/test/stuckLoading.test.ts`: the page with the dots in the list, and without, and with the last answer first.
- `supabase/tests/stuck_saved_copy.sh`: when the last answer is kept, what is read again for it, two people at the same moment, and the way back.
- `supabase/tests/people_paths.sh`, `_shared/personPath.test.ts`, `_shared/personUpdate.test.ts`: the dots and the update.

## Stopped in the middle of sign-up

Someone who sent a paper or answers and stopped before the end often thinks they only wait for us. Two things help:

- `/documents`, after a send: while the sign-up is open it says "not finished yet" with a button back, never "you don't need to do anything".
- `public.unfinished_signup_due` + `_shared/unfinishedSignup.ts` (every 10 minutes, `loan-access {"unfinished_signup": true}`): 20 minutes after they went quiet, one message that names what is missing; a second one 6 hours later, by day. Never while a proof link is open. Switch `unfinished_signup_nudge` = on. Dry look: `select public.unfinished_signup_due(true);`

## "Are you still interested?"

George, 2026-12-26: a way to tell them where they stand and let them say they are still interested, which also keeps the
24-hour chat open. Messenger lets us write to somebody for 24 hours after they last wrote; a tap on a button is a message
from them.

- **What**: the words of "Send an update", a link to their next step, then "Are you still interested?" with two buttons, yes
  and no. Only the question when they were told in the last 12 hours (an update, our "book your call" reminder, or the call
  offer after 12 quiet hours), when they were asked before at the same step, or when a paper is owed while the card says
  "nothing to do now".
- **Who**: everybody still being decided (not after our yes, a no, with a call booked, or blocked). At most three times in
  14 days, never within 12 hours, and not again for 90 days after a no. `public.still_interested_rows(users)` says for any
  person whether they may be asked, and why not.
- **When**: in the last two daytime hours before the chat closes (09:00 to 21:00 in Manila). Not when one of us wrote to them by
  hand in the last 20 hours, while they are answering their interview, with a betting question open, when they said they do not
  want the loan, or when they asked us something that nobody answered.
- **Before the interview is sent** the second sign-up reminder asks it (`prescreenStartNudge.ts`), so nobody gets both.
- **Yes**: thanks, and their next step with a button. **No**: thanks, and a post to the team, who decide. **No answer**:
  nothing. No answer changes an application.
- **Facebook refuses the message** (they blocked the Page or closed their account): not counted, and not tried again for 12 hours.
  A failure on our side is tried again on the next run.
- Saved in `public.still_interested` (service role only), with the time the chat would have closed without an answer.
- Code: `_shared/stillInterested.ts` (words, timing), `_shared/stillInterestedRun.ts` (sending; the timed job
  `still-interested-10min` through `person-update`), `_shared/stillInterestedCall.ts` (the small half in `sendpulse-events`, for the
  answers, and in `loan-access`, for the sign-up reminder: they call `person-update`). Tests: `supabase/tests/still_interested.sh`.
- Switch: `telegram_bot_settings.still_interested` = `on`. A look that sends nothing:
  `{"still_interested": true, "dry": true, "ids": ["<user id>"]}`.

## What they answered in the app, copied into Messenger

George, 2026-12-28: the follow-up questions of the app also stand in their Messenger chat, with what they answered, so they know it
arrived and the team sees what is going on.

- **What**: one message: each question in the words they saw, their answer, then "Nice job!", or how many questions are still open and
  the link. Copied: our questions about a paper, the questions on a proof link (and a paper they say they cannot send), and the
  follow-up questions of the sign-up interview once it is sent. A photo or a video is only named.
- **Not copied**: what they answered on Messenger itself, lines our own code wrote in place of an answer, questions whose shown words
  were not kept, a question that names betting, and anything about a password or a code. Long numbers are hidden. Words: `_shared/answerCopy.ts`.
- **When**: 5 minutes after their last answer, and for at most 24 hours. Held while the team is in the chat (2 hours), while they wait for an
  answer from us, while a question of ours waits for theirs, and at night when it could not go out at once. At most one per half hour.
  Not with a closed chat (Facebook, 24 hours), and not to anyone turned down, blocked or paused. `public.app_answers_due(users)` says
  for any person whether it is time, and if not, why.
- **Never twice**: every answer is written into `public.app_answer_copies` (service role only) before it is sent. One that failed is not
  sent again.
- **The other bots** do not see these messages: `readChat` in `_shared/chatAnswers.ts` leaves them out, as their questions are answered.
- Code: `_shared/answerCopyRun.ts`, job `app-answers-5min` through `person-update`. Tests: `supabase/tests/app_answers.sh`.
- Switch: `telegram_bot_settings.app_answers_since` = the time to start from. No row = off. A look that sends nothing:
  `{"app_answers": true, "dry": true, "ids": ["<user id>"]}`.

## Quiet applications: a reminder, a warning, a pause

Every 30 minutes (:22 and :52), 09:00 to 21:00 in Manila: `person-update {"quiet_check": true}`. It looks at everyone we have not
said yes or no to and whose own Home card says the next move is theirs. It counts from the last thing they did (a message, a
sign-in, an answer, a paper).

| Quiet for | What happens |
| --- | --- |
| 3 hours | A reminder: the words of "Send an update", so what is done, what is missing, one button. Once more a day later. |
| 12 hours, nothing from us in that time either, and most papers are in | The offer of a call, once (see below). |
| 3 days | "What stopped you?": did something not work, was it not clear, is a paper hard to get? Once, no list of papers. |
| 5 days, and 4 days after the first reminder | A warning: "we will pause your application on Friday, January 1". |
| About 7 days, on the day we named, at least 2 days after the warning | Paused. They are told it is not a no. |

- **The offer of a call** (George and his co-founder, 2026-12-28). "Most papers" = the interview is sent, a pay paper or a money
  history is here, and one or two papers are missing. They get the booking page, and with it a yes for a call only
  (`team_decided_by` = `auto: call offered, papers still missing`), never for a loan: the papers are still needed after the call.
  Telegram names what is missing, so whoever takes the call can say it. Anything a person must look at first (who they are, their
  job, betting, their loans, weak answers) = no offer by itself. No booking reminder after it (that one says "you passed"), and a message that reached nobody
  takes the yes back. Code: `_shared/quietCall.ts`,
  migration `20261228030000_quiet_call_offer.sql`. Its own switch: `telegram_bot_settings.quiet_call_offer` = `on`.
- **Graded, no yes or no yet** (stage `decision`) = the wait is ours: never "what stopped you", a warning, a pause or "lost". The
  offer of a call still goes out, and so does the reminder that names what is theirs to send (at most twice).
- **"What stopped you?"** (George, 2026-12-28) goes out when nothing of ours went out since their third quiet day. In the database it
  is an `ask`, so it counts as a reminder. Their answer is read like every other message (`stuck_chats`) and the team sees it.
- **A pause is not a rejection.** Nothing on the account changes. It is a row in `quiet_steps`, and it ends by itself with the next thing
  they do. The team gets a post when it starts and when it ends.
- **Messenger while the chat is open** (23 hours after they last wrote). After that a notification, with WhatsApp or an email
  beside it. Never as a person's reply (`humanAgent`): that is for the team only.
- **Nobody can be reached** (chat closed, no email, no notifications): no warning and no pause. The team is told once, with
  how long "Send an update" still works on Messenger.
- **At most one reminder in 20 hours**, whoever sent it: `quiet_rows.told_at` counts the sign-up reminders, the paper reminders,
  proof links, the AI's questions and the team's button. A new kind of reminder gets a line in `app_private.our_reminders`. At most 4 in 14 days.
- **Left alone** (`quiet_rows.skip`): decided, blocked, test accounts, lenders, Indonesia, went on with another account, wrote STOP,
  said they do not want the loan, asked something nobody answered (`stuck_chats`), a person of the team wrote by hand in
  the last 20 hours (as after a reminder of our own: `TEAM_HOLD_MS`), told to come back on a later day, a betting question is open, a sign-up reminder still to come, quiet for over 14 days
  before this started.
- A warning or a pause waits until our reader has seen their last message in the chat.
- Their page shows what went out: it is kept in `person_updates` too, "by the quiet check".

Code: `_shared/quietCheck.ts` (when, and the words), `_shared/quietCheckRun.ts` (sending), migrations `20261227160000_quiet_check.sql`
and `20261227235800_team_message_holds_reminder.sql`.
Switch: `telegram_bot_settings.quiet_check` = `on`. Dry look, sends nothing: `{"quiet_check": true, "dry": true}`, with `"ids"` for some
people only. Tests: `_shared/quietCheck.test.ts`, `supabase/tests/quiet_check.sh`.

## The line of dots, read at a glance (2026-12-28)

`src/app/admin/stuck/pathStops.ts` turns the steps of `personPath.ts` into what the admin sees, on the person page and on Stuck people:

- Four parts: They applied, What they sent, Our decision, The loan.
- A tick is only for what we checked and found good, and for our own yes. What a person only did (signed up, sent the interview) is a plain purple dot. A finished interview is not a yes.
- A word under every name: Sent, Good, Not here, Not booked, For a call.
- Betting has its own dot on the person page, with the amount. Its button says in which paper. The amount is the largest find, never a sum, because the same bets are often on two papers.
- A pin with a number stands over every dot that holds the person up. The button with the same number explains it. Where they stand is number 1.
- Over the line: how many steps are done, and who said yes, to what and when.

`public.admin_person_checklist` sends `betting` and `decided` for this (migration 20261228200000). The checklist itself and the rules that read it did not change.
