// The applicant's end screen comes from the server (check-loan-input kind prescreen_intake_end): only the outcome,
// the real first limit and the "Not yet" reason; no tier, no group, no team wording.
import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2';

import { fakeSvc } from './fakeSvc.test-helper.ts';
import { intakeEndView } from './intakePlacement.ts';

const TOKEN = 'a'.repeat(32);
const file = (card: string) => ({ files: [{ path: `${TOKEN}/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const read = (card: string, php: number | null) => ({
   path: `${TOKEN}/intake-${card}-1.jpg`,
   status: 'read',
   readable: true,
   doc_type: card === 'proof' ? 'payslip' : 'other',
   monthly_php: php,
   period_days: 30,
   currency: 'PHP',
   warnings: [],
   amount_due: card === 'bill' ? 900 : null,
   months_late: card === 'bill' ? 0 : null
});
const done = {
   work: 'job',
   payday: 'end',
   worktime: { type: 'full', days: 5 },
   side: { has: 'no', from: [], amount: null },
   proof: file('proof'),
   debts: { has: 'no', who: [], monthly: null, late: null },
   purpose: { v: 'bills' },
   payback: 'payday'
};
const svcWith = (row: Record<string, unknown>) =>
   fakeSvc({ pre_screenings: [{ id: 'p1', token: TOKEN, user_id: 'u1', intake_flow: true, ...row }] }) as unknown as SupabaseClient;

Deno.test('the end view: the real first limit for a result, nothing about tiers', async () => {
   // Said ₱14,001–20,000, the proof shows ₱17,000: tier 3, first limit $15.
   const v = await intakeEndView(
      svcWith({ intake: { ...done, band: 'b14' }, intake_reads: { proof: read('proof', 17_000) } }),
      'u1',
      TOKEN
   );
   assertEquals(v, { ok: true, outcome: 'result', start: 15, notYetReason: null });
   // ₱10,000–14,000 shown: tier 2, $10 (rent, bills, the bill card: the longer set of the two lowest bands).
   const low = {
      ...done,
      band: 'b10',
      rent: { mode: 'pay', amount: 3000 },
      bills: { none: false, amount: 1000 },
      late: { v: 'no', amount: null },
      bill: file('bill'),
      backup: 'wait'
   };
   const v2 = await intakeEndView(
      svcWith({ intake: low, intake_reads: { proof: read('proof', 12_000), bill: read('bill', null) } }),
      'u1',
      TOKEN
   );
   assertEquals(v2, { ok: true, outcome: 'result', start: 10, notYetReason: null });
   assertEquals(Object.keys(v).sort(), ['notYetReason', 'ok', 'outcome', 'start']);
});
Deno.test(
   'the end view: held (a person decides) has no amount; "Not yet" carries the reason; the draft counts before the send',
   async () => {
      const held = await intakeEndView(svcWith({ intake: { work: 'job', band: 'b20' }, intake_reads: {} }), 'u1', TOKEN);
      assertEquals(held, { ok: true, outcome: 'held', start: null, notYetReason: null });
      const notYet = await intakeEndView(svcWith({ intake: null, draft_intake: { work: 'student' } }), 'u1', TOKEN);
      assertEquals(notYet, { ok: true, outcome: 'not_yet', start: null, notYetReason: 'student' });
   }
);
Deno.test("the end view: only the caller's own pre-screening with the income questions", async () => {
   assertEquals(await intakeEndView(svcWith({ intake: done }), 'someone-else', TOKEN), { ok: false, error: 'not_found' });
   assertEquals(await intakeEndView(svcWith({ intake: done, intake_flow: false }), 'u1', TOKEN), { ok: false, error: 'not_found' });
   assertEquals(await intakeEndView(svcWith({ intake: done }), 'u1', 'not-a-token'), { ok: false, error: 'bad_request' });
});
