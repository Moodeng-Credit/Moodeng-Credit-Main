// Which surprise video questions someone gets. Everyone here is made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import { dayOf, type PaperDoc, paperCount, pickVideoQuestions, type PreScreenFacts, rowsOf, usable } from './videoQuestions.ts';

const NOW = Date.parse('2026-12-16T05:00:00Z');
const slip = (over: Record<string, unknown> = {}, flags: unknown = []): PaperDoc => ({
   doc_type: 'payslip',
   flags,
   extracted: {
      readable: true,
      currency: 'PHP',
      period_end: '2026-11-30',
      payslip: {
         employer: 'Sample Foods Inc',
         gross_pay: 20000,
         total_deductions: 3500,
         net_pay: 16500,
         deduction_lines: [
            { label: 'SSS', amount: 900 },
            { label: 'Cash advance', amount: 2600 }
         ],
         ...over
      }
   }
});
const history = (rows: Array<[string, number, string]>, extra: Record<string, unknown> = {}, flags: unknown = []): PaperDoc => ({
   doc_type: 'gcash_history',
   flags,
   extracted: { readable: true, currency: 'PHP', transactions: rows.map(([date, amount, description]) => ({ date, amount, description })), ...extra }
});
const pick = (docs: PaperDoc[], pre: PreScreenFacts = null, seed = 'a') => pickVideoQuestions({ docs, pre, seed, now: NOW });
const kinds = (docs: PaperDoc[], pre: PreScreenFacts = null, seed = 'a') => pick(docs, pre, seed).map((q) => q.kind);

Deno.test('a payslip and a history: three questions, all from the papers', () => {
   const docs = [slip(), history([['2026-12-03', 8000, 'From: J. SAMPLE'], ['2026-12-04', -5000, 'Send Money to K.']])];
   for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const qs = pick(docs, null, seed);
      assertEquals(qs.length, 3);
      assertEquals(paperCount(qs), 3);
      assertEquals(new Set(qs.map((q) => q.kind)).size, 3);
      assert(qs.some((q) => q.kind === 'money_in'));
   }
});

Deno.test('the question never gives the answer away; the paper line does (team only)', () => {
   const docs = [slip(), history([['2026-12-03', 8000, 'From: J. SAMPLE'], ['2026-12-04', -5000, 'Send Money to K.']])];
   for (const seed of ['a', 'b', 'c', 'd', 'e', 'f'])
      for (const q of pick(docs, null, seed)) {
         for (const words of [q.text.en, q.text.fil]) {
            assert(!/SAMPLE|Sample Foods|SSS|Cash advance|Send Money/i.test(words), words);
            // Neutral: nothing sounds like an accusation.
            assert(!/suspicious|fake|wrong|problem|mismatch|peke|mali/i.test(words), words);
         }
         if (q.kind === 'money_in') {
            assertEquals(q.text.en, 'On 3 December, ₱8,000 came into your account. Who sent it, and what was it for?');
            assert(q.paper.includes('J. SAMPLE'));
         }
         if (q.kind === 'slip_deductions') assert(q.paper.includes('Cash advance ₱2,600'));
      }
});

Deno.test('papers we may have read wrong are not used: two accounts read as one, sums that fail, another currency', () => {
   const rows: Array<[string, number, string]> = [['2026-12-03', 8000, 'From: J. SAMPLE']];
   assertEquals(usable(history(rows, {}, [{ code: 'running_balance', severity: 'red' }])), false);
   assertEquals(usable(history(rows, {}, [{ code: 'balance_math', severity: 'red' }])), false);
   assertEquals(usable(slip({}, [{ code: 'payslip_math', severity: 'red' }])), false);
   assertEquals(usable(history(rows, { currency: 'QAR' })), false);
   assertEquals(usable(history(rows, { accounts: [{ currency: 'QAR' }, { currency: 'PHP' }] })), false);
   assertEquals(usable(history(rows, { readable: false })), false);
   // A plain note does not spoil the paper, and other flags (no regular income) are no reading problem.
   assertEquals(usable(history(rows, {}, [{ code: 'running_balance', severity: 'info' }])), true);
   assertEquals(usable(history(rows, {}, [{ code: 'no_regular_income', severity: 'orange' }])), true);
   assertEquals(paperCount(pick([history(rows, {}, [{ code: 'running_balance', severity: 'red' }])])), 0);
});

Deno.test('rows nobody should be asked about: loans, reversals, own money, small, old, future, broken dates', () => {
   const doc = history([
      ['2026-12-03', 8000, 'GLoan disbursement'],
      ['2026-12-03', 5600, 'Received from PDAX'],
      ['2026-12-03', 5000, 'Reversal Transaction'],
      ['2026-12-03', 5000, 'Transfer from GoalSave'],
      ['2026-12-03', 14000, 'Transfer from 09171234567 to 09181234567'],
      ['2026-12-03', 3500, 'Cash-in by debit card'],
      ['2026-12-03', 900, 'From: SMALL'],
      ['2026-09-03', 9000, 'From: OLD'],
      ['2026-12-25', 9000, 'From: FUTURE'],
      ['2026-13-40', 9000, 'From: BROKEN'],
      ['', 9000, 'From: NO DATE'],
      ['2026-12-05', 7000, 'From: GOOD']
   ]);
   assertEquals(rowsOf([doc], null, NOW).map((r) => r.text), ['From: GOOD']);
   // The same row on two papers is one row.
   assertEquals(rowsOf([doc, doc], null, NOW).length, 1);
});

Deno.test('nothing readable (paid in cash): still three questions, none claims to come from a paper', () => {
   const qs = pick([]);
   assertEquals(qs.map((q) => q.kind), ['workday', 'payback', 'busy_day']);
   assertEquals(paperCount(qs), 0);
   assert(qs.every((q) => !/payslip|account/i.test(q.text.en)));
});

Deno.test('a new borrower: the pre-screening read is used, history, payslip and payslip month', () => {
   const pre: PreScreenFacts = {
      intake_reads: {
         gcash: {
            currency: 'PHP',
            readable: true,
            warnings: [],
            history: { largest_in: [{ php: 2400, date: '2026-12-06', text: 'Send Money from R.' }] }
         },
         bill: { readable: true }
      },
      payslip_month: { slips: [{ gross_pay: 8444.38, net_pay: 7376.44, employer: 'Sample Foods Inc', period_end: '2026-12-06' }] },
      grade: { income: { read: { currency: 'PHP', warnings: [], net_pay: null, gross_pay: null } } }
   };
   const qs = pick([], pre);
   assertEquals(qs.length, 3);
   assertEquals(paperCount(qs), 3);
   const cut = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((s) => pick([], pre, s)).find((q) => q.kind === 'slip_deductions');
   assertEquals(cut?.text.en, 'Your payslip says ₱8,444 before deductions and ₱7,376 take-home. What was taken off, and why?');
});

Deno.test('a doubtful pre-screening read is left alone', () => {
   const pre: PreScreenFacts = {
      intake_reads: {
         gcash: { currency: 'PHP', warnings: ['two accounts'], history: { largest_in: [{ php: 2400, date: '2026-12-06', text: 'X' }] } },
         proof: { currency: 'USD', warnings: [], history: { largest_in: [{ php: 2400, date: '2026-12-06', text: 'X' }] } }
      },
      grade: { income: { read: { currency: 'PHP', warnings: ['numbers do not add up'], net_pay: 9000, gross_pay: 10000 } } }
   };
   assertEquals(paperCount(pick([], pre)), 0);
});

Deno.test('odd shapes never throw', () => {
   const odd = { extracted: { transactions: [{}, { date: '2026-12-01' }], payslip: { net_pay: 0 } }, flags: 'no' } as unknown as PaperDoc;
   assertEquals(pick([odd, { extracted: null }, {}], { intake_reads: { a: null, b: 'x' }, payslip_month: {}, grade: null } as never).length, 3);
});

Deno.test('the same seed gives the same questions', () => {
   const docs = [slip(), history([['2026-12-03', 8000, 'A'], ['2026-12-04', 7000, 'B'], ['2026-12-05', 6000, 'C'], ['2026-12-06', -5000, 'D']])];
   assertEquals(kinds(docs, null, 'x1'), kinds(docs, null, 'x1'));
   assert(new Set(Array.from({ length: 30 }, (_, i) => pick(docs, null, `s${i}`).map((q) => q.text.en).join('|'))).size > 4);
});

Deno.test('dates', () => {
   assertEquals(dayOf('2026-12-03'), { en: '3 December', fil: 'Disyembre 3' });
   assertEquals(dayOf('2026-02-31'), null);
   assertEquals(dayOf(null), null);
});
