import { assert, assertEquals } from 'jsr:@std/assert@1';

import type { IntakeAnswers, IntakeRead, IntakeReads } from './intakeCards.ts';
import { evaluateIntake } from './intakeEvaluate.ts';
import { placeIntake, proofAskQuestion } from './intakePlacement.ts';
import { payAnswerOn, payAnswerWait, payWaitOf, withPayWait } from './payAnswer.ts';

// Everyone here is made up.
const file = (card: string) => ({ files: [{ path: `t/intake-${card}-1.jpg`, name: 'a.jpg', mime: 'image/jpeg', size: 1 }] });
const A: IntakeAnswers = { work: 'job', payday: 'd1530', worktime: { type: 'full', days: 6 }, band: 'b20', proof: file('proof'), rent: { mode: 'none', amount: null }, bills: { none: true, amount: null }, debts: { has: 'no', who: [], monthly: null, late: null }, purpose: { v: 'food' }, payback: 'payday' } as IntakeAnswers;
const read = (php: number | null, x: Partial<IntakeRead> = {}): IntakeReads => ({
   proof: { path: 't/intake-proof-1.jpg', status: 'read', readable: true, doc_type: 'gcash_history', monthly_php: php, period_days: 31, currency: 'PHP', warnings: [], ...x }
});
const wait = (gap: Parameters<typeof payAnswerWait>[3], a = A, r = read(4_000)) => payAnswerWait(a, r, evaluateIntake(a, r), gap);
const said = (answer: string | null) => ({ asked: true, answer });

Deno.test('her answer decides what follows', () => {
   assertEquals(wait(said('other_account'))?.wait, 'papers_pay_lands');
   assertEquals(wait(said('cash'))?.wait, 'papers_payslips');
   assertEquals(wait(said(null))?.wait, 'person');
   // Her own words, as our AI understood them.
   assertEquals(wait(said('the rest is in another account'))?.wait, 'papers_pay_lands');
   assertEquals(wait(said('the rest comes in cash'))?.wait, 'papers_payslips');
   // Placed as before: she agreed, it was sales, or she explained something else.
   for (const a of ['proof_right', 'sales', 'we read an amount wrong', 'x']) assertEquals(wait(said(a)), null);
   // Never asked, or no interview: nothing to go by.
   assertEquals(wait({ asked: false, answer: null }), null);
   assertEquals(wait(null), null);
   // Answered on the income card only.
   assertEquals(wait(null, { ...A, mismatch: { v: 'cash' } })?.wait, 'papers_payslips');
   assertEquals(wait(null, { ...A, mismatch: { v: 'cash' }, mismatch2: { v: 'proof_right' } } as IntakeAnswers), null);
});

Deno.test('a history shorter than 28 days: the rest of it first; days not read = not called short', () => {
   assertEquals(wait(said('other_account'), A, read(4_000, { period_days: 8 }))?.wait, 'papers_history');
   assertEquals(wait(said('cash'), A, read(4_000, { period_days: 27 }))?.wait, 'papers_history');
   assertEquals(wait(said('cash'), A, read(4_000, { period_days: 28 }))?.wait, 'papers_payslips');
   assertEquals(wait(said('cash'), A, read(4_000, { period_days: null }))?.wait, 'papers_payslips');
   assertEquals(wait(said('proof_right'), A, read(4_000, { period_days: 8 })), null);
   assertEquals(wait(said(null), A, read(4_000, { period_days: 8 }))?.wait, 'person');
});

Deno.test('only a history, and only under half the bottom of her band', () => {
   assertEquals(wait(said('cash'), A, read(4_000, { doc_type: 'payslip' })), null);
   assertEquals(wait(said('cash'), A, read(10_000)), null);
   assert(wait(said('cash'), A, read(9_999)));
   assertEquals(wait(said('cash'), A, read(null)), null);
   assertEquals(wait(said('cash'), { ...A, band: 'u10' }, read(100)), null);
});

Deno.test('while we wait: no tier from the low figure, held, and no second ask on Messenger', () => {
   const placed = evaluateIntake({ ...A, mismatch: { v: 'cash' } }, read(4_000));
   assertEquals([placed.tier, placed.group], ['u10', 'g1']);
   assert(proofAskQuestion(placed));
   const held = withPayWait(placed, wait(said('cash')));
   assertEquals([held.tier, held.group, held.start, held.outcome], [null, null, null, 'held']);
   // What the ladder reads is as today, and it says where that is.
   assertEquals([held.shownPhp, held.tier1, held.pay_wait?.not_final], [placed.shownPhp, placed.tier1, { tier: 'u10', group: 'g1' }]);
   assert(held.holds.includes('pay_paper') && !held.holds.some((h) => h.startsWith('tier1')));
   assertEquals(proofAskQuestion(held), null);
   // No answer: placed as before, and a person looks.
   const none = withPayWait(placed, wait(said(null)));
   assertEquals([none.tier, none.group], [placed.tier, placed.group]);
   assertEquals(none.holds, [...placed.holds, 'pay_none']);
   assertEquals(proofAskQuestion(none), null);
   assertEquals(withPayWait(placed, null), placed);
});

Deno.test('the team’s one line: what she stated, what the paper shows, her answer, what we wait for', () => {
   assertEquals(
      wait(said('other_account'))?.line,
      '💼 Pay account: said ₱20–25k, their GCash shows ₱4,000 a month; says the rest is in another account; we wait for that account’s history, it is on their list.'
   );
   assert(wait(said(null))!.line.endsWith('gave no answer; a person looks, nothing was sent to them.'));
   assertEquals(payWaitOf(JSON.parse(JSON.stringify(wait(said('cash')))))?.wait, 'papers_payslips');
   for (const odd of [null, 'x', [], {}, { wait: 1 }]) assertEquals(payWaitOf(odd), null);
});

// placeIntake with a stand-in database: what it reads and what it saves.
const db = (value: string | null | Error, gap: unknown = { answer: 'other_account' }) => {
   const reads: string[] = [];
   const saved: Array<{ p_result: Record<string, unknown>; p_profile: Record<string, unknown> }> = [];
   const svc = {
      from: (table: string) => {
         const q = {
            select: (cols: string) => (reads.push(`${table}:${cols}`), q),
            eq: () => q,
            maybeSingle: () => {
               if (table === 'telegram_bot_settings') return value instanceof Error ? Promise.reject(value) : Promise.resolve({ data: value === null ? null : { value }, error: null });
               return Promise.resolve({ data: { gap }, error: null });
            }
         };
         return q;
      },
      rpc: (_: string, args: (typeof saved)[number]) => (saved.push(args), Promise.resolve({ data: { ok: true }, error: null }))
   };
   return { svc: svc as unknown as Parameters<typeof placeIntake>[0], reads, saved };
};
const ROW = { id: 'ps1', intake_flow: true, intake: A, intake_reads: read(4_000) };

Deno.test('the switch: off, missing, odd or unreadable = exactly as before, and the answer is not even read', async () => {
   const before = evaluateIntake(A, read(4_000));
   for (const v of ['off', null, 'yes', '', new Error('down')]) {
      const d = db(v);
      assertEquals(await placeIntake(d.svc, ROW, null), before);
      assertEquals(d.saved[0].p_result, before as unknown as Record<string, unknown>);
      assertEquals(d.saved[0].p_profile.monthly_income, 'under_10k');
      assert(!d.reads.some((r) => r.includes('said_vs_shown')));
   }
   assertEquals(await payAnswerOn(db('"on"').svc), true);
});

Deno.test('on: her profile is filled exactly as with the switch off, so nobody gets more than today', async () => {
   const [on, off] = [db('on'), db('off')];
   const out = await placeIntake(on.svc, ROW, null);
   await placeIntake(off.svc, ROW, null);
   assertEquals(out?.pay_wait?.wait, 'papers_pay_lands');
   assertEquals(on.saved[0].p_profile, off.saved[0].p_profile);
   assertEquals(on.saved[0].p_profile.monthly_income, 'under_10k');
   assertEquals(on.reads.filter((r) => r.startsWith('telegram_bot_settings')).length, 1);
   // What the database test of the limit works with is what is really saved (supabase/tests/pay_answer_ceiling.sh).
   const kept = JSON.parse(Deno.readTextFileSync(new URL('../../tests/pay_answer_ceiling.json', import.meta.url)));
   assertEquals(JSON.parse(JSON.stringify({ off: off.saved[0], on: on.saved[0] }, (k, v) => (k === 'p_id' ? undefined : v))), kept);
   // She agreed with the proof: as before.
   const right = db('on', { answer: 'proof_right' });
   assertEquals(await placeIntake(right.svc, ROW, null), evaluateIntake(A, read(4_000)));
   assertEquals(right.saved[0].p_profile.monthly_income, 'under_10k');
});
