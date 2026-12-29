import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { overrideReject } from './overrideReject.ts';

// Made-up people. `calls` = which of the shared decisions ran, in order.
const world = (status: string, o: { decision?: string | null; loans?: Array<Record<string, unknown>>; cancel?: string | null | Error } = {}) => {
   const calls: string[] = [];
   const svc = fakeSvc({
      users: [{ id: 'u1', loan_access_status: status }],
      pre_screenings: [{ id: 'p1', user_id: 'u1', status: 'graded', team_decision: o.decision ?? null, created_at: '2026-01-01' }],
      loans: o.loans ?? [],
      admin_audit_logs: []
   });
   const deps = {
      stopNewLoans: (_s: unknown, _u: string, _by: string, reason: string) => (
         calls.push(`stop:${reason}`), Promise.resolve({ ok: true, summary: 'No new loans.', owing: false })
      ),
      rejectUser: () => (calls.push('reject'), Promise.resolve({ ok: true, summary: 'Rejected.' })),
      cancelUpcomingCall: () => {
         calls.push('cancel');
         if (o.cancel instanceof Error) return Promise.reject(o.cancel);
         return Promise.resolve(o.cancel === undefined ? 'No upcoming call.' : o.cancel);
      },
      stampPreScreenPost: () => (calls.push('stamp'), Promise.resolve())
   };
   // deno-lint-ignore no-explicit-any
   const run = (was: 'call' | 'loan') => overrideReject(svc, { userId: 'u1', was, by: 'Ana (admin panel)', actorId: 'a1' }, deps as any);
   return { svc, calls, run };
};
const REQUEST = { id: 'l1', tracking_id: 'LOAN-1', borrower_user_id: 'u1', loan_status: 'Requested', lender_user_id: null, funded_at: null };
const LENT = { ...REQUEST, id: 'l2', tracking_id: 'LOAN-2', loan_status: 'Lent', lender_user_id: 'x', funded_at: '2026-01-01' };

Deno.test('loan: no new loans, the call is cancelled, only the unfunded request goes and is saved whole first', async () => {
   const w = world('approved', { loans: [{ ...REQUEST }, { ...LENT }], cancel: null });
   const r = await w.run('loan');
   assertEquals(r.ok, true);
   assertEquals(w.calls, ['stop:team_request', 'cancel']);
   assertEquals(w.svc.rows.loans.map((l) => l.id), ['l2']);
   const logs = w.svc.rows.admin_audit_logs as Array<{ action: string; actor_user_id: string; metadata: { loan?: unknown; was?: string } }>;
   assertEquals(logs.map((l) => l.action), ['loan_request_snapshot', 'override_reject']);
   assertEquals(logs[0].metadata.loan, REQUEST);
   assertEquals(logs[1].metadata.was, 'loan');
   assert(r.summary.includes('LOAN-1 was removed') && r.summary.includes('booked call was cancelled'));
});

Deno.test('call: the same reject as someone undecided, and the pre-screening no longer says good', async () => {
   const w = world('none', { decision: 'good', loans: [{ ...REQUEST }] });
   const r = await w.run('call');
   assertEquals(r.ok, true);
   assertEquals(w.calls, ['reject', 'stamp']);
   const screen = w.svc.rows.pre_screenings[0];
   assertEquals(screen.team_decision, 'not_fit');
   assert(screen.team_rejected_at);
   assertEquals(w.svc.rows.loans.length, 0);
});

Deno.test('nothing happens when the yes on the screen is no longer theirs', async () => {
   for (const [w, was] of [
      [world('rejected'), 'loan'],
      [world('none', { decision: 'good' }), 'loan'],
      [world('approved', { decision: 'good' }), 'call'],
      [world('none'), 'call'],
      [world('pending', { decision: 'not_fit' }), 'call']
   ] as const) {
      const r = await w.run(was);
      assertEquals(r.ok, false);
      assertEquals(w.calls, []);
      assertEquals(w.svc.writes.length, 0);
   }
});

Deno.test('they are rejected already, so a call that did not cancel is said, never thrown, and the rest goes on', async () => {
   const w = world('approved', { loans: [{ ...REQUEST }], cancel: new Error('Cal.com is down') });
   const r = await w.run('loan');
   assertEquals(r.ok, true);
   assert(r.summary.includes('NOT cancelled') && r.summary.includes('Cal.com is down'));
   assertEquals(w.svc.rows.loans.length, 0);
});

Deno.test('a request that could not be saved first is not removed', async () => {
   const w = world('approved', { loans: [{ ...REQUEST }] });
   const from = w.svc.from;
   // deno-lint-ignore no-explicit-any
   w.svc.from = (t) => (t === 'admin_audit_logs' ? ({ insert: () => Promise.resolve({ error: { message: 'full' } }) } as any) : from(t));
   const r = await w.run('loan');
   assertEquals(w.svc.rows.loans.length, 1);
   assert(r.summary.includes('LOAN-1 was NOT removed') && r.summary.includes('Not written to the log'));
});
