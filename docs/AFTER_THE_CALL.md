# After the call: who said yes, and what waits

Two questions, two presses. "Showed up" used to approve the person for a loan in the same moment, so nobody could tell who
had said yes, and people were approved who should not have been.

1. **Did they come?** "Showed up" or "No-show" (Admin → Calls, the call sheet, Users, Telegram, `/showed`, `/noshow`).
   It saves that they came and nothing else: `users.video_call_outcome = 'attended'`, `loan_access_status` stays
   `pending`. The borrower gets no message.
2. **Yes or no to a loan?** "Approve for loan" or "Reject" (the same places, `/approve`, `/reject`). Only this lets them
   borrow, and only this tells them.

## The list
Admin → Calls → **After the call** (`/admin/calls?view=after`), read from `public.admin_after_call()`:

| Group | Who is in it |
|---|---|
| Waiting for our yes or no | came, not approved, not rejected (60 days) |
| Approved for a loan, something is missing | approved, their request is on hold, or no request yet (30 days, first loan) |
| Approved for a loan, waiting for money | approved, their request is on the board |

Each yes stands with a name and a time: "Yes from Emma, 1:27 PM". The name comes from `public.loan_decisions`, written by
`rememberDecision` (`_shared/loanAccess.ts`). A yes from before this list has no name, and the list says so.
What is missing, and whose turn it is, are the words of `app_private.person_stage` and `stage_team_line`, the same as on
Stuck people.

## Their request meanwhile
A request that waits for the call goes on the board with the **yes for a loan**, not with "Showed up". In between its hold is
`awaiting_yes`; the borrower reads that our team is checking it. Trigger: `app_private.hold_requests_on_call_change`.
Words for the hold: `_shared/requestHoldWords.ts`.

## Changing this
- A new way to say yes to a loan goes through `approveUser` or `decideLoanAccess`: they save who it was.
- A new button on a person says call or loan, never a plain "Approve".
- Tests: `supabase/tests/after_the_call.sh` (a throwaway database), `_shared/afterTheCall.test.ts`,
  `src/test/callApprovalsSection.test.ts`. The look with made-up people: `/stuck-preview?state=after` (dev only).
