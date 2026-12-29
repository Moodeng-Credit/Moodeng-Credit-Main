import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { approveCleanForLoan } from './cleanLoan.ts';
import { fakeSvc } from './fakeSvc.test-helper.ts';
import { approveUser, decideLoanAccess, decideRejectFollowUp } from './loanAccess.ts';
import { loanLock, maySkipSpending } from './spendingRule.ts';
import { recordCallOutcome } from './videoCallOutcome.ts';

// No yes for a loan before we saw the account they spend from (George, 2026-12-29): every way in, with a made-up person.
type Row = Record<string, unknown>;
const MISSING = [{ user_id: 'u1', state: 'missing', words: 'only 9 days of GCash seen' }];
const SEEN = [{ user_id: 'u1', state: 'seen', words: 'a month of GCash seen' }];
const CHECKING = [{ user_id: 'u1', state: 'checking', words: null }];
const db = (states: unknown, user: Row = {}, requests: Row[] = [], more: Record<string, unknown> = {}) => {
   const svc = fakeSvc(
      {
         users: [{ id: 'u1', username: 'test1', loan_access_status: 'none', video_call_outcome: null, market: null, ...user }],
         loan_access_requests: requests,
         telegram_bot_settings: [{ key: 'spending_exception_by', value: 'Boss-1, boss-2' }],
         pre_screenings: [{ id: 's1', user_id: 'u1', team_decision: null, loan_no_call_at: null }]
      },
      { spending_states: states, get_loan_flow: 'call', clean_for_loan: { clean: true }, ...more }
   );
   // The tests of the send itself are elsewhere: nothing here may leave this computer.
   globalThis.fetch = () => Promise.resolve(new Response('{"ok":true,"result":{}}'));
   // fakeSvc has no .or(); here it only ever asks "not decided yet", which the row is.
   const chain = svc.from;
   svc.from = (t: string) => {
      const b = chain(t) as Record<string, unknown>;
      b.or = () => b;
      return b;
   };
   return svc;
};
const user = (svc: ReturnType<typeof db>) => svc.rows.users[0] as Row;
const status = (svc: ReturnType<typeof db>) => user(svc).loan_access_status;
const REQ = (kind: string): Row => ({ id: 'r1', user_id: 'u1', kind, status: 'pending', created_at: '2026-12-29T00:00:00Z' });

Deno.test('the lock: missing and still checking wait; seen, rule off, approved already, Indonesia and the exception do not', async () => {
   assertStringIncludes((await loanLock(db(MISSING) as never, 'u1')) ?? '', 'only 9 days of GCash seen. Only George can make an exception');
   assertStringIncludes((await loanLock(db(CHECKING) as never, 'u1')) ?? '', 'still being read');
   assertEquals(await loanLock(db(SEEN) as never, 'u1'), null);
   assertEquals(await loanLock(db([]) as never, 'u1'), null);
   assertEquals(await loanLock(db(MISSING, { loan_access_status: 'approved' }) as never, 'u1'), null);
   assertEquals(await loanLock(db(MISSING, { market: 'ID' }) as never, 'u1'), null);
   assertEquals(await loanLock(db(MISSING) as never, 'u1', true), null);
   assert(!/bet|gambl/i.test((await loanLock(db(MISSING) as never, 'u1')) ?? ''));
});

Deno.test('the database does not answer: they wait', async () => {
   const svc = db(MISSING);
   svc.rpc = () => Promise.reject(new Error('down'));
   assert(await loanLock(svc as never, 'u1'));
});

Deno.test('who may make the exception: only the ids in the setting', async () => {
   assertEquals(await maySkipSpending(db(MISSING) as never, 'boss-1'), true);
   assertEquals(await maySkipSpending(db(MISSING) as never, 'BOSS-2'), true);
   assertEquals(await maySkipSpending(db(MISSING) as never, 'boss'), false);
   assertEquals(await maySkipSpending(db(MISSING) as never, null), false);
   const none = db(MISSING);
   none.rows.telegram_bot_settings = [];
   assertEquals(await maySkipSpending(none as never, 'boss-1'), false);
});

Deno.test('approve on their page: refused, nothing saved', async () => {
   const svc = db(MISSING);
   assertEquals((await approveUser(svc, 'u1', 'Rosa')).ok, false);
   assertEquals(status(svc), 'none');
   assertEquals(svc.writes, []);
});

Deno.test('approve after all, for a rejected person: refused, and they stay rejected', async () => {
   const svc = db(MISSING, { loan_access_status: 'rejected' });
   const r = await decideRejectFollowUp(svc, 'u1', 'approve', 'Rosa');
   assertEquals([r.ok, r.retry, status(svc)], [false, true, 'rejected']);
   assertEquals(svc.writes, []);
});

Deno.test('a request without a call: refused, and it stays open', async () => {
   const svc = db(MISSING, {}, [REQ('approval')]);
   const r = await decideLoanAccess(svc, 'r1', 'approved', 'Rosa');
   assertEquals([r.ok, status(svc), svc.rows.loan_access_requests[0].status], [false, 'none', 'pending']);
   assertEquals(svc.writes, []);
});

Deno.test('"Showed up" with a request: that they came is saved, the loan waits', async () => {
   const svc = db(MISSING, {}, [REQ('call')]);
   const r = await decideLoanAccess(svc, 'r1', 'approved', 'Rosa');
   assertEquals(r.ok, false);
   assertStringIncludes(r.summary, 'That they came to the call is saved');
   assertEquals([user(svc).video_call_outcome, status(svc), svc.rows.loan_access_requests[0].status], ['attended', 'none', 'pending']);
});

Deno.test('a no is never locked by this', async () => {
   const svc = db(MISSING, {}, [REQ('approval')]);
   await decideLoanAccess(svc, 'r1', 'rejected', 'Rosa').catch(() => null);
   assertEquals(svc.rows.loan_access_requests[0].status, 'rejected');
});

Deno.test('everything in and checked, no call: the yes is taken back when the loan is refused', async () => {
   const svc = db(MISSING);
   assertEquals((await approveCleanForLoan(svc, 's1', 'Rosa')).ok, false);
   assertEquals(status(svc), 'none');
   assertEquals((svc.rows.pre_screenings[0] as Row).team_decision, null);
});

Deno.test('"Showed up" without a request: saved, not approved, and nobody is told they can borrow', async () => {
   const svc = db(MISSING, { video_call_starts_at: '2026-12-29T00:00:00Z' });
   const r = await recordCallOutcome(svc, 'u1', 'attended', 'Rosa');
   assertEquals([r.ok, user(svc).video_call_outcome, status(svc)], [true, 'attended', 'none']);
   assertStringIncludes(r.summary, 'Not approved for a loan yet');
   assert(r.stamp?.buttons, 'the button to approve later stays on the card');
});

Deno.test('seen: the same tap lets them borrow, as before', async () => {
   const svc = db(SEEN);
   await approveUser(svc, 'u1', 'Rosa');
   assertEquals(status(svc), 'approved');
   const held = db(MISSING);
   await approveUser(held, 'u1', 'George', { skipSpending: true });
   assertEquals(status(held), 'approved');
});
