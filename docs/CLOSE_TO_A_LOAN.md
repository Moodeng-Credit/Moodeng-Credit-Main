# Who is close to a loan (Admin → Home)

George, 2026-12-27: "it really needs to refresh every 6 hours on how close people are to finishing and what remains", "buttons
for each person who is close", "so we know the AI is going to do it, not us", "10x simpler". One card per person: photo,
job, wanted loan, one line that says what is left, and ONE next thing. It took the place of the box "How far people are".

## What a card says

Every card has one of three owners, worked out by the server:

| Owner | The card shows | When |
|---|---|---|
| The AI | "The AI reminds Ana to finish the interview", with the time | something of ours really goes out by itself, and it can reach them |
| You | one button to the exact page | our move, or they wrote on Messenger and nobody answered |
| Them | "Let the AI do it", or no button when no way reaches them | nothing is planned |

**A card never promises what will not happen.** The time comes from the reminder's own rule: `quietDue` (the check on quiet
applications), `startNudgeDue`, `nudgeDue`. When a reminder was due several times and did not go out, the card says
nothing about it. A new automatic message = a line in `_shared/closeAuto.ts`, or the card says "No reminder is planned".

## The order

| Shelf | Who |
|---|---|
| Almost done, big, 6 at the most | past the interview, moved in the last 5 days, and somebody can do something |
| New since yesterday | signed up yesterday or today (Bangkok), as George asked the same day |
| On the way | started, or past the interview and quiet |
| Just started, or quiet | everybody else on the list, also: paused, no way to reach them, "I don't want the loan any more" |

Fewest steps left first; then our move; then who waits longest. Who is on the list at all is the rule of Stuck people
(`_shared/stuckList.ts`): stopped in the last 7 days or graded and still without our yes or no (`waitsForYesNo`, however long;
a long wait never puts them above somebody who is closer), nobody who looks like a no, and before the interview nobody who gave no
answer for a day after we checked in (`quietAtBottom`). They come back with the next thing they do, and Stuck people names them.
Somebody who waits for our answer on Messenger stays: the database gives no `check_in_at` for them.

## The button for everybody

George, 2026-12-27: "an overall button on that page so AI can contact all of them and get them to finish". On top of the shelves:
**Write to all N who have to finish**. It looks at everybody again when the list is older than 30 minutes, then names who gets a
message, how many do not and why, and says it when it is night in the Philippines. Nothing goes out before a second press:

- **Yes, send to N**: the words on each card, four at a time, and then the same follow-up as "Let the AI do it".
- **Let Claude write them**: only for an admin with a folder in `claude_folders`. Opens Claude on that computer with
  `.claude/skills/finish-everyone/SKILL.md` (only on that computer, never in this repository). Claude reads each person, writes its
  own words, shows them all, and sends after a yes, through `{"run": "send", "userId", "text"}` (`"dry": true` sends nothing).

One press for many people is not a reply to one person, so it keeps to the rules of a timer (`forAll` in `_shared/closeWork.ts`):

| In it | Not in it |
|---|---|
| their turn, nothing planned | heard from us in the last 20 hours, whoever of us wrote (`app_private.our_reminders`, or the team in the chat) |
| Messenger open (24 hours), or a notification, or an email | anybody wrote in the chat in the last 2 hours |
| | waits for our answer, wants no loan, paused, "not now", another question of ours is open |

The server asks all of it again right before each message (`forAllNow`, `public.close_people_heard`): an old list on somebody's screen
sends nothing twice. `message.all` on a card: `yes`, `lately` or `card` (only from their own card).

## The buttons

- **Let the AI do it**: sends the words on the card at once, as the reply of the person who pressed (Messenger takes that for 7
  days after they last wrote). Then it goes on by itself. Up to our yes or no: the check on quiet applications
  (`docs/STUCK_PEOPLE.md`). After it: `runFollows` in `_shared/closeWork.ts`, at most 3 messages for one step, by day in Manila, only
  while Facebook lets a timer write (24 hours), else a notification or an email. It stops when they finish, when they ask
  something, or when nothing reaches them, and then the card is yours again.
- **Ask**: a question about this one person. It reads the facts of the card, the last messages and their Messenger chat, and
  answers with our own AI (Gemini). It can write a message for you to send. It sends nothing by itself.
- **Open in Claude**: opens Claude on your own computer with the job typed in, the same as "Get unstuck with Claude" on Stuck people
  (`docs/STUCK_PEOPLE.md`). The link holds the person's id and nothing else about them.
  Only for an admin whose folder is in `telegram_bot_settings.claude_folders` (`{"<admin user id>": "/path"}`); nobody else gets it.

## When

Every 6 hours: 6 AM, 12 PM, 6 PM and 12 AM in Bangkok (cron `close-people-6h`), and with "Check now". The planned ones also post the queue on
Telegram first (docs/STUCK_PEOPLE.md). Opening Home shows the last look at
once; when it is older than that, a new one runs behind it. Kept for 3 days in `close_boards`, to say what moved since the
look before.

It reads everybody once: `public.admin_stuck_page` gives the list with the facts for the dots in it. Dots that did not come along are asked
for (`admin_people_paths`). A database without that function: the list (`admin_stuck_people`) and all dots apart, as before.

| Piece | Where |
|---|---|
| The shape of a card, shared with the browser | `_shared/closePeople.ts` |
| Order, owner and words (pure) | `_shared/closeBoard.ts` |
| What the AI does by itself, and when (pure) | `_shared/closeAuto.ts` |
| Reading everybody, starting, following up | `_shared/closeWork.ts` |
| Ask, and sending a draft | `_shared/closeAsk.ts` |
| The function | `supabase/functions/close-people` |
| Tables, timers, `public.close_people_extra` | migration `20261227180000_close_people.sql` |
| When we last wrote, `public.close_people_heard` | migration `20261227231000_close_people_everyone.sql` |
| The cards | `src/app/admin/close/`, look: `/stuck-preview?state=close` (dev only) |

Dry look, saves and sends nothing: `{"run": "board", "dry": true}`, `{"run": "follow", "dry": true}` and `{"run": "send", …, "dry": true}` with `X-Admin-Token`.
Tests: `_shared/closePeople.test.ts`, `supabase/tests/close_people.sh`, `src/test/closeBox.test.ts`.
