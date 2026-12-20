import { assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { buildNextLoanReadText, describeOnboarding, describeTiming } from './repayNextLoanRead.ts';

const funded = '2026-11-16T15:04:22Z';
const due = '2026-12-16T00:00:00Z';

Deno.test('repaid ~40h after funding on a 30-day loan is very_early', () => {
   const t = describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: '2026-11-18T06:48:59Z' });
   assertEquals(t.label, 'very_early');
   assertStringIncludes(t.line, '40h after funding');
});

Deno.test('repaid a week into a 30-day loan is early', () => {
   assertEquals(describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: '2026-11-23T00:00:00Z' }).label, 'early');
});

Deno.test('repaid a few days before due is near_on_time', () => {
   assertEquals(describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: '2026-12-12T00:00:00Z' }).label, 'near_on_time');
});

Deno.test('repaid on the due day is near_on_time, two days after is late', () => {
   assertEquals(describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: '2026-12-16T15:00:00Z' }).label, 'near_on_time');
   assertEquals(describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: '2026-12-18T15:00:00Z' }).label, 'late');
});

Deno.test('W6 "Move my due date": how early reads the date before their own moves; late reads the moved date; 0 = today', () => {
   // 30-day loan due 16 Dec, moved +7 to 23 Dec.
   const moved = { id: 'x', funded_at: funded, due_date: '2026-12-23T00:00:00Z', due_timezone: 'Asia/Manila', due_moved_days: 7 };
   const lent = { id: 'x', funded_at: funded, due_date: due, due_timezone: 'Asia/Manila' };
   for (const paidAt of ['2026-11-18T06:48:59Z', '2026-11-23T00:00:00Z', '2026-12-12T00:00:00Z', '2026-12-16T15:00:00Z']) {
      assertEquals(describeTiming({ ...moved, repaid_at: paidAt }), describeTiming({ ...lent, repaid_at: paidAt }), paidAt);
   }
   // Paid 8 Dec: near on time for the loan as lent; on the moved date alone it read "early" (59% of a 37-day term).
   assertEquals(describeTiming({ ...moved, repaid_at: '2026-12-08T00:00:00Z' }).label, 'near_on_time');
   assertEquals(describeTiming({ ...moved, due_moved_days: 0, repaid_at: '2026-12-08T00:00:00Z' }).label, 'early');
   // Paid 20 Dec: after the date it was lent with, before the moved one: not late.
   assertEquals(describeTiming({ ...moved, repaid_at: '2026-12-20T00:00:00Z' }).label, 'near_on_time');
   assertEquals(describeTiming({ ...moved, repaid_at: '2026-12-25T00:00:00Z' }).label, 'late');
   assertStringIncludes(describeTiming({ ...moved, repaid_at: '2026-12-25T00:00:00Z' }).line, 'late');
   // Nothing moved (0 or missing): the very same result as before.
   for (const paidAt of ['2026-11-18T06:48:59Z', '2026-12-12T00:00:00Z', '2026-12-18T15:00:00Z']) {
      assertEquals(describeTiming({ ...lent, due_moved_days: 0, repaid_at: paidAt }), describeTiming({ id: 'x', funded_at: funded, due_date: due, repaid_at: paidAt }));
   }
});

Deno.test('message shows verdict, next amount and reasons', () => {
   const text = buildNextLoanReadText({
      username: 'someone',
      loanAmount: 15,
      nextAmount: 25,
      verified: true,
      cap: null,
      timingLine: 'Paid 40h after funding.',
      hasSheet: true,
      siblingsLine: 'Same referral code: 3 others',
      read: { verdict: 'check', timing: 'suspicious_early', afford: 'yes', reasons: ['a', 'b', 'c', 'd'], ask_on_messenger: 'What did you restock?' }
   });
   assertStringIncludes(text, '🟡 Check with them first');
   assertStringIncludes(text, 'up to $25 (this one $15)');
   assertStringIncludes(text, '⚠️ suspiciously early');
   assertStringIncludes(text, 'Ask: What did you restock?');
   assertEquals(text.includes('• d'), false);
});

Deno.test('onboarding line: sign-up → call → approval → first loan', () => {
   const line = describeOnboarding({
      signedUpAt: '2026-11-16T09:34:08Z',
      callAt: '2026-11-16T13:45:00Z',
      approvedAt: '2026-11-16T13:55:44Z',
      firstRequestedAt: '2026-11-16T14:16:03Z',
      firstFundedAt: '2026-11-16T15:04:22Z'
   });
   assertEquals(
      line,
      'call 4h after sign-up → approved 11 min after the call → first loan asked 20 min after approval → funded 48 min later (sign-up to cash: 6h)'
   );
});

Deno.test('onboarding line without a call', () => {
   assertStringIncludes(describeOnboarding({ signedUpAt: '2026-11-16T09:00:00Z' }), 'no call on record');
});

Deno.test('stored read row: verdict/timing/afford/reasons, junk dropped (2026-11-29)', async () => {
   const { nextLoanReadRow } = await import('./repayNextLoanRead.ts');
   const row = nextLoanReadRow({ id: 'loan-x', borrower_user_id: 'user-x' }, { verdict: 'hold', timing: 'suspicious_early', afford: 'tight', reasons: ['a', 2, 'b', 'c', 'd'] });
   if (JSON.stringify(row) !== JSON.stringify({ loan_id: 'loan-x', user_id: 'user-x', verdict: 'hold', timing: 'suspicious_early', afford: 'tight', reasons: ['a', 'b', 'c'] })) {
      throw new Error(JSON.stringify(row));
   }
   const empty = nextLoanReadRow({ id: 'loan-y', borrower_user_id: 'user-y' }, {});
   if (empty.verdict !== null || empty.reasons.length !== 0) throw new Error(JSON.stringify(empty));
});
