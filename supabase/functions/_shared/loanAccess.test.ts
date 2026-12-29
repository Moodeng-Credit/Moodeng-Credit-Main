import { assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   buildDecisionCallback,
   decideLoanAccess,
   escapeLike,
   findPendingRequest,
   parseDecisionCallback,
   shortId
} from './loanAccess.ts';

const REQ_ID = '3f2a9c10-1b2c-4d5e-8f90-a1b2c3d4e5f6';

// A tiny stand-in for the supabase-js query builder: every chained call is recorded, and the
// terminal await resolves through `respond(table, calls)`.
type Call = [string, ...unknown[]];
const fakeSupabase = (respond: (table: string, calls: Call[]) => { data: unknown; error: unknown }) => ({
   from(table: string) {
      const calls: Call[] = [];
      const builder: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'in', 'ilike', 'lt', 'update', 'insert']) {
         builder[method] = (...args: unknown[]) => {
            calls.push([method, ...args]);
            return builder;
         };
      }
      builder.maybeSingle = () => Promise.resolve(respond(table, calls));
      builder.single = () => Promise.resolve(respond(table, calls));
      builder.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
         Promise.resolve(respond(table, calls)).then(resolve, reject);
      return builder;
   }
});

Deno.test('admin button callback data round-trips and stays under Telegram’s 64-byte limit', () => {
   const approve = buildDecisionCallback('approved', REQ_ID);
   const reject = buildDecisionCallback('rejected', REQ_ID);
   assertEquals(approve, `la:a:${REQ_ID}`);
   assertEquals(new TextEncoder().encode(approve).length <= 64, true);
   assertEquals(parseDecisionCallback(approve), { decision: 'approved', requestId: REQ_ID });
   assertEquals(parseDecisionCallback(reject), { decision: 'rejected', requestId: REQ_ID });
});

Deno.test('unrelated or malformed callback data is ignored', () => {
   assertEquals(parseDecisionCallback(undefined), null);
   assertEquals(parseDecisionCallback('la:x:' + REQ_ID), null);
   assertEquals(parseDecisionCallback('la:a:not-a-uuid'), null);
   assertEquals(parseDecisionCallback('something-else'), null);
});

Deno.test('shortId is the 8-char prefix admins type after /approve', () => {
   assertEquals(shortId(REQ_ID), '3f2a9c10');
});

const pending = [
   { id: REQ_ID, user_id: 'u1', status: 'pending' },
   { id: '3f2a9c10-ffff-4d5e-8f90-000000000000', user_id: 'u2', status: 'pending' },
   { id: 'aa11bb22-1b2c-4d5e-8f90-a1b2c3d4e5f6', user_id: 'u3', status: 'pending' }
];

Deno.test('/approve <id prefix> finds the one pending request it names', async () => {
   const svc = fakeSupabase((table) => (table === 'loan_access_requests' ? { data: pending, error: null } : { data: null, error: null }));
   const found = await findPendingRequest(svc, 'aa11');
   assertEquals(typeof found === 'object' && found !== null ? found.user_id : found, 'u3');
});

Deno.test('/approve with a prefix shared by two requests asks for more of the id', async () => {
   const svc = fakeSupabase((table) => (table === 'loan_access_requests' ? { data: pending, error: null } : { data: null, error: null }));
   assertEquals(await findPendingRequest(svc, '3f2a9c10'), 'ambiguous');
});

Deno.test('/approve @username falls back to that borrower’s pending request', async () => {
   const svc = fakeSupabase((table) =>
      table === 'loan_access_requests' ? { data: pending, error: null } : { data: { id: 'u2' }, error: null }
   );
   const found = await findPendingRequest(svc, '@maria');
   assertEquals(typeof found === 'object' && found !== null ? found.user_id : found, 'u2');
});

Deno.test('a second admin tap on an already-decided request changes nothing', async () => {
   const svc = fakeSupabase((table, calls) => {
      const isUpdate = calls.some(([m]) => m === 'update');
      if (table === 'loan_access_requests' && isUpdate) return { data: null, error: null }; // no longer pending
      if (table === 'loan_access_requests') return { data: { status: 'approved', decided_by: '@george' }, error: null };
      throw new Error(`unexpected ${table} call — the borrower must not be touched`);
   });
   const result = await decideLoanAccess(svc, REQ_ID, 'rejected', '@emma');
   assertEquals(result, { ok: false, summary: 'Already approved by @george — nothing changed.' });
});

Deno.test('the decision update is conditional on the request still being pending', async () => {
   let updateCalls: Call[] = [];
   const svc = fakeSupabase((table, calls) => {
      if (table === 'loan_access_requests' && calls.some(([m]) => m === 'update')) {
         updateCalls = calls;
         return { data: null, error: null };
      }
      return { data: null, error: null };
   });
   await decideLoanAccess(svc, REQ_ID, 'approved', '@george');
   assertEquals(
      updateCalls.filter(([m]) => m === 'eq'),
      [
         ['eq', 'id', REQ_ID],
         ['eq', 'status', 'pending']
      ]
   );
});

Deno.test('username lookups escape LIKE wildcards ("maria_s" must not match "mariaXs")', () => {
   assertEquals(escapeLike('maria_s'), 'maria\\_s');
   assertEquals(escapeLike('50%off'), '50\\%off');
   assertEquals(escapeLike('plain'), 'plain');
});

Deno.test('approved WhatsApp template: first name, else "there"', async () => {
   const { buildApprovedWhatsAppTemplate } = await import('./loanAccess.ts');
   assertEquals(buildApprovedWhatsAppTemplate('Tala').components[0].parameters[0].text, 'Tala');
   assertEquals(buildApprovedWhatsAppTemplate(null).name, 'moodeng_approved');
   assertEquals(buildApprovedWhatsAppTemplate('  ').components[0].parameters[0].text, 'there');
});

Deno.test('reject follow-up buttons: callbacks round-trip and the picked choice drops out', async () => {
   const { buildRejectFollowUpCallback, parseRejectFollowUpCallback, rejectFollowUpButtons } = await import('./loanAccess.ts');
   const userId = '11111111-2222-3333-4444-555555555555';
   for (const step of ['for_good', 'for_now', 'approve'] as const) {
      const parsed = parseRejectFollowUpCallback(buildRejectFollowUpCallback(step, userId));
      if (parsed?.step !== step || parsed.userId !== userId) throw new Error(`round-trip failed for ${step}`);
   }
   if (parseRejectFollowUpCallback('la:r:abc') !== null) throw new Error('parsed a non-follow-up callback');
   const texts = (picked?: 'for_good' | 'for_now') => rejectFollowUpButtons(userId, picked).flat().map((b) => b.text);
   if (texts().length !== 3) throw new Error('expected three buttons before a choice');
   if (texts('for_good').some((t) => t.includes('For good'))) throw new Error('For good should drop out once picked');
   if (texts('for_now').some((t) => t.includes('For now'))) throw new Error('For now should drop out once picked');
   if (!texts('for_now').some((t) => t.includes('Approve after all'))) throw new Error('Approve after all must stay');
});

// First-loan amount in the approved message: their own amount only when their group is known.
Deno.test('first-loan amount: known group → their own start; anything unsure → no number', async () => {
   const { knownFirstLoanUsd, withFirstLoanAmount } = await import('./loanAccess.ts');
   // deno-lint-ignore no-explicit-any
   const svc = (res: unknown, error: unknown = null): any => ({ rpc: () => Promise.resolve({ data: res, error }) });
   assertEquals(await knownFirstLoanUsd(svc({ start: 10, group: 'g1', source: 'sign_up', answered: true }), REQ_ID), 10);
   assertEquals(await knownFirstLoanUsd(svc({ start: '15', group: 'g3', source: 'income_proof' }), REQ_ID), 15);
   assertEquals(await knownFirstLoanUsd(svc({ start: 15, group: 'g4', source: 'team' }), REQ_ID), 15);
   // Never gave their income (or no such account): the group is only the default, so no number.
   assertEquals(await knownFirstLoanUsd(svc({ start: 15, group: 'g4', source: 'sign_up', answered: false }), REQ_ID), null);
   assertEquals(await knownFirstLoanUsd(svc({ start: 15, group: null }), REQ_ID), null); // from before the groups
   assertEquals(await knownFirstLoanUsd(svc({ ceiling: 60 }), REQ_ID), null);
   assertEquals(await knownFirstLoanUsd(svc(null), REQ_ID), null);
   assertEquals(await knownFirstLoanUsd(svc({ start: 10, group: 'g1' }, { message: 'boom' }), REQ_ID), null);
   // deno-lint-ignore no-explicit-any
   assertEquals(await knownFirstLoanUsd({ rpc: () => Promise.reject(new Error('down')) } as any, REQ_ID), null);
   assertEquals(withFirstLoanAmount('Tap to request your first loan.\nPay on time.', 10), 'Tap to request your first $10 loan.\nPay on time.');
});

Deno.test('goodbye before the call: the loan apps are left out for a lot of betting, and when the betting could not be read', async () => {
   const { leaveLoanAppsOut } = await import('./loanAccess.ts');
   const LINE = JSON.stringify({ mode: 'on', gambling_hold_under: 1000 });
   const asked: unknown[] = [];
   // deno-lint-ignore no-explicit-any
   const svc = (size: unknown, value: string | null = LINE, error: unknown = null): any => ({
      ...fakeSupabase(() => ({ data: value === null ? null : { value }, error: null })),
      rpc: (fn: string, args: unknown) => (asked.push([fn, args]), Promise.resolve({ data: size, error }))
   });
   assertEquals(await leaveLoanAppsOut(svc({ php: 15000, open: 0 }), REQ_ID), true);
   assertEquals(asked, [['betting_size', { p_user: REQ_ID }]]);
   assertEquals(await leaveLoanAppsOut(svc({ php: 1000, open: 0 }), REQ_ID), true);
   assertEquals(await leaveLoanAppsOut(svc({ php: 999, open: 0 }), REQ_ID), false);
   assertEquals(await leaveLoanAppsOut(svc({ php: null, open: 0 }), REQ_ID), false); // no betting found
   assertEquals(await leaveLoanAppsOut(svc({ php: null, open: 3 }), REQ_ID), false); // amounts not read: not proven to be a lot
   assertEquals(await leaveLoanAppsOut(svc({ php: 1000, open: 0 }, null), REQ_ID), true); // no setting: ₱1,000
   // The line at 0 = any betting counts, and no betting still does not.
   const ZERO = JSON.stringify({ gambling_hold_under: 0 });
   assertEquals(await leaveLoanAppsOut(svc({ php: 50, open: 0 }, ZERO), REQ_ID), true);
   assertEquals(await leaveLoanAppsOut(svc({ php: null, open: 0 }, ZERO), REQ_ID), false);
   assertEquals(await leaveLoanAppsOut(svc(null, LINE, { message: 'boom' }), REQ_ID), true);
   // deno-lint-ignore no-explicit-any
   assertEquals(await leaveLoanAppsOut({ ...svc(null), rpc: () => Promise.reject(new Error('down')) } as any, REQ_ID), true);
});

Deno.test('goodbye before the call: which words go out, and only this message looks at the betting', async () => {
   const { notifyBorrower, rejectedMessageFor } = await import('./loanAccess.ts');
   let looked = 0;
   // deno-lint-ignore no-explicit-any
   const svc = (php: number | null, market = 'PH'): any => ({
      ...fakeSupabase((table) => (table === 'users' ? { data: { id: REQ_ID, market }, error: null } : { data: null, error: null })),
      rpc: (fn: string) => {
         if (fn === 'betting_size') looked++;
         return Promise.resolve({ data: fn === 'betting_size' ? { php, open: 0 } : null, error: null });
      }
   });
   // deno-lint-ignore no-explicit-any
   const borrower = { id: REQ_ID, email: null, messenger_psid: null, chat_id: null } as any;
   assertEquals((await notifyBorrower(svc(15000), borrower, 'rejected_pre_call')).kind, 'rejected_linked');
   assertEquals((await notifyBorrower(svc(null), borrower, 'rejected_pre_call')).kind, 'rejected_pre_call');
   assertEquals(looked, 2);
   assertEquals((await notifyBorrower(svc(15000), borrower, 'rejected')).kind, 'rejected');
   assertEquals(looked, 2);
   assertEquals((await notifyBorrower(svc(15000, 'ID'), borrower, 'rejected_pre_call')).kind, 'rejected'); // Indonesia: as before
   assertEquals(looked, 2);
   // The words: the ones the automatic reject for betting sends. No loan apps, no reason.
   const { title, body } = rejectedMessageFor(true, 'gambling').message;
   assertEquals(`${title}\n${body}`, "Thank you for applying 💜\nWe can't offer you a loan. We know that's not the news you wanted.\nYou don't need to send anything more.");
   assertEquals(/tala|maya|gcash|billease|bet|gambl|casino/i.test(`${title} ${body}`), false);
});
