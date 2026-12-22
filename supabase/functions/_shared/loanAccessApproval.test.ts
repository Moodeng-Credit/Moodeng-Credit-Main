import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { approvalGateClosed, loadApprovedFacts, returningApprovedMessage, STAGING_FIRST_LOAN_USD, withFirstLoanAmount } from './loanAccess.ts';

// The approved message while the ladder gate is CLOSED reads exactly as on staging ("your first $15 loan");
// the number-less wording is only for an open gate (final review 2026-11-30, SHOULD-FIX b).
const svc = (row: unknown, error: unknown = null) =>
   ({ from: () => ({ select: () => ({ limit: () => ({ maybeSingle: async () => ({ data: row, error }) }) }) }) }) as never;

Deno.test('the gate read: closed when not deployed or no such table; open / unreadable → not closed', async () => {
   assertEquals(await approvalGateClosed(svc({ functions_deployed_at: null })), true);
   assertEquals(await approvalGateClosed(svc(null, { code: 'PGRST205', message: "Could not find the table 'public.ladder_deploy_state'" })), true);
   assertEquals(await approvalGateClosed(svc({ functions_deployed_at: '2026-12-01T00:00:00Z' })), false);
   assertEquals(await approvalGateClosed(svc(null, { code: 'XX000', message: 'boom' })), false);
});

Deno.test('closed: both approved texts become staging\'s, byte for byte', async () => {
   const src = await Deno.readTextFile(new URL('./loanAccess.ts', import.meta.url));
   const stg = await new Deno.Command('git', { args: ['show', 'origin/staging:supabase/functions/_shared/loanAccess.ts'], stdout: 'piped', stderr: 'null' }).output().then((o) => new TextDecoder().decode(o.stdout)).catch(() => '');
   const bodies = [...src.matchAll(/body: '(Great meeting you! Tap to request your first loan[^']*)'/g)].map((m) => m[1]);
   assertEquals(bodies.length, 2);
   for (const b of bodies) {
      const closed = withFirstLoanAmount(b, STAGING_FIRST_LOAN_USD);
      if (!closed.includes('your first $15 loan')) throw new Error(closed);
      if (stg && !stg.includes(closed)) throw new Error(`not staging's text: ${closed}`);
   }
   // and the send path uses it while closed
   if (!/gateClosed \? STAGING_FIRST_LOAN_USD/.test(src)) throw new Error('send path does not use the staging amount while closed');
});

Deno.test('approved: the words fit the person (George 2026-12-23: "she asks why 15")', () => {
   const body = (f: Parameters<typeof returningApprovedMessage>[0]) => returningApprovedMessage(f)?.body.split('\n')[0] ?? null;
   assertEquals(body({ borrowedBefore: false, owing: false }), null);
   assertEquals(body({ requestUsd: 29, borrowedBefore: true, owing: false, limitUsd: 29 }), "We have your $29 loan request. You don't need to make a new one.");
   assertEquals(body({ requestUsd: 15, borrowedBefore: false, owing: false }), "We have your $15 loan request. You don't need to make a new one.");
   assertEquals(body({ borrowedBefore: true, owing: false, limitUsd: 29 }), 'Welcome back! You can borrow again, up to $29.');
   assertEquals(body({ borrowedBefore: true, owing: false, limitUsd: null }), 'Welcome back! You can borrow again.');
   assertEquals(body({ borrowedBefore: true, owing: true, limitUsd: 29 }), 'Welcome back! You can ask for your next loan once you repay the one you have.');
});

const people = (loans: unknown, cs: number | null, error: unknown = null) =>
   ({
      from: (table: string) => {
         const q: Record<string, unknown> = {};
         for (const k of ['select', 'eq', 'order']) q[k] = () => q;
         q.maybeSingle = () => Promise.resolve({ data: { cs }, error: null });
         q.then = (ok: (v: unknown) => unknown) => ok(table === 'loans' ? { data: loans, error } : { data: null, error: null });
         return q;
      }
   }) as never;
Deno.test('approved: what we read about them', async () => {
   const now = new Date().toISOString();
   const old = '2026-10-01T00:00:00Z';
   const paid = { loan_amount: 20, loan_status: 'Lent', repayment_status: 'Paid', funded_at: old, created_at: old };
   assertEquals(await loadApprovedFacts(people([{ loan_amount: 29, loan_status: 'Requested', created_at: now }, paid], 29), 'u'), { requestUsd: 29, borrowedBefore: true, owing: false, limitUsd: 29 });
   // Turned down, or older than 7 days: not a request any more.
   assertEquals((await loadApprovedFacts(people([{ loan_amount: 29, loan_status: 'Requested', on_hold_reason: 'not_sent', created_at: now }, paid], 29), 'u'))?.requestUsd, null);
   assertEquals((await loadApprovedFacts(people([{ loan_amount: 29, loan_status: 'Requested', created_at: old }], 29), 'u'))?.requestUsd, null);
   assertEquals((await loadApprovedFacts(people([{ ...paid, repayment_status: 'Unpaid' }], 29), 'u'))?.owing, true);
   assertEquals(await loadApprovedFacts(people([], 15), 'u'), { requestUsd: null, borrowedBefore: false, owing: false, limitUsd: 15 });
   // Not read: the message for new people, as before.
   assertEquals(await loadApprovedFacts(people(null, 15, { message: 'timeout' }), 'u'), null);
});
