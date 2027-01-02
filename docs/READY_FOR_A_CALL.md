# Ready for a call, and close

George, 2026-12-29: "can we have a definition of what close is, so we can do it more automatically", then "Yes, build it": the
Claude batch gives people who are ready a yes for a **call** by itself. Never a yes for a loan.

## The definition

**Ready for a call** = all five:

1. The interview is sent and graded, and there is no yes or no from us yet.
2. Their pay is proven: a paper in their name, and the money seen arriving.
3. A month of the account they spend from was seen (`app_private.spending_state`).
4. Betting under ₱1,000 in all, in every look at their papers (all of Claude's and our app's own), not only the newest.
5. Claude read all their papers after the newest one came in, and found no changed paper and no big open question. Not on hold.

**Close** = only number 2 or only number 3 is missing. A locked paper or something big that is open as well = not close.

`app_private.call_ready(user)` answers `ready`, `close` (and what is missing), `read` (nothing speaks against it, Claude still has to
read all papers) or `no` with the reason. Anything it cannot look up is `no`. Also `no`: they said they want no loan, they went on with
another account, they wrote to us and wait for an answer, a question of the team is still open, our own check has a warning (a paper
that looks edited, another name, money that is not theirs, linked accounts).

## How it runs

After every Claude batch (on George's Mac, every 2 hours, 6:00 to 22:00 Bangkok):

1. The batch reads all papers of the people who are at `read` (`app_private.call_ready_list`). That answer has a part `call`.
2. `app_private.approve_ready_calls(false)` gives the yes to who is `ready`, 5 people at most, 8:00 to 21:00 in the Philippines. The
   rule is asked again right before each yes, and the yes is saved only while nobody decided.
3. The yes is the same step as **Approve for call** on Admin: the Telegram card says so, and they are told to book.
4. Their page gets a note with what to ask on the call. Telegram gets one post with who got a yes, what to ask, and who is close. Close
   people are named once, and again only when something else is missing.

It says `AI (Claude read all papers: ready for a call)` as who decided, so every rule that needs a **person's** yes still waits for one.

## Switch

`telegram_bot_settings.ready_call = 'on'` (on since 2027-01-02). No row = off. A dry look works while it is off and changes nothing:

```sql
select app_private.approve_ready_calls(true);
select * from app_private.call_ready_list();
```

Tests: `supabase/tests/ready_for_call.sh`.
