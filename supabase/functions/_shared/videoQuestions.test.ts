// Which surprise video questions someone gets. Everyone here is made up.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';

import {
   dayOf,
   type LastLoan,
   onlyTotalRead,
   paperCount,
   type PaperDoc,
   pickVideoQuestions,
   type PreScreenFacts,
   rowsOf,
   type SlipScan,
   usable
} from './videoQuestions.ts';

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
   extracted: {
      readable: true,
      currency: 'PHP',
      transactions: rows.map(([date, amount, description]) => ({ date, amount, description })),
      ...extra
   }
});
const pick = (docs: PaperDoc[], pre: PreScreenFacts = null, seed = 'a') => pickVideoQuestions({ docs, pre, seed, now: NOW });
const kinds = (docs: PaperDoc[], pre: PreScreenFacts = null, seed = 'a') => pick(docs, pre, seed).map((q) => q.kind);

Deno.test('a payslip and a history: three questions, all from the papers', () => {
   const docs = [
      slip(),
      history([
         ['2026-12-03', 8000, 'From: J. SAMPLE'],
         ['2026-12-04', -5000, 'Send Money to K.']
      ])
   ];
   for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const qs = pick(docs, null, seed);
      assertEquals(qs.length, 3);
      assertEquals(paperCount(qs), 3);
      assertEquals(new Set(qs.map((q) => q.kind)).size, 3);
      assert(qs.some((q) => q.kind === 'money_in'));
   }
});

Deno.test('the question never gives the answer away; the paper line does (team only)', () => {
   const docs = [
      slip(),
      history([
         ['2026-12-03', 8000, 'From: J. SAMPLE'],
         ['2026-12-04', -5000, 'Send Money to K.']
      ])
   ];
   let sawOut = false;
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
         if (q.kind === 'money_out') {
            // "Left your account" was read as "what remained" (2026-12-29): never that word.
            assert(/^On \d+ \w+, ₱[\d,]+ was sent out of your account\. Where did it go\?$/.test(q.text.en), q.text.en);
            assert(q.text.fil.endsWith('sa account mo. Saan ito napunta?'), q.text.fil);
            sawOut = true;
         }
      }
   assert(sawOut);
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
      ['2026-12-03', 1400, 'From: SMALL'],
      ['2026-12-03', -1800, 'Pay via Scanned QR'],
      ['2026-12-03', -2300, 'PAPIWDL'],
      ['2026-12-03', -7000, 'W/D FR SAV SAMPLE BRANCH'],
      ['2026-09-03', 9000, 'From: OLD'],
      ['2026-12-25', 9000, 'From: FUTURE'],
      ['2026-13-40', 9000, 'From: BROKEN'],
      ['', 9000, 'From: NO DATE'],
      ['2026-12-05', 7000, 'From: GOOD']
   ]);
   assertEquals(
      rowsOf([doc], null, NOW).map((r) => r.text),
      ['From: GOOD']
   );
   // The same row on two papers is one row.
   assertEquals(rowsOf([doc, doc], null, NOW).length, 1);
});

Deno.test('nothing readable (paid in cash): three questions, none claims to come from a paper, at most one about work', () => {
   const seeds = Array.from({ length: 40 }, (_, i) => `s${i}`);
   for (const seed of seeds) {
      const qs = pick([], null, seed);
      assertEquals(qs.length, 3);
      assertEquals(new Set(qs.map((q) => q.kind)).size, 3);
      assertEquals(qs[0].kind, 'payback');
      assertEquals(paperCount(qs), 0);
      assert(qs.filter((q) => q.kind === 'workday' || q.kind === 'busy_day').length <= 1);
      assert(qs.every((q) => !/payslip|account/i.test(q.text.en)));
   }
   // Friends do not all get the same three.
   assert(new Set(seeds.map((s) => kinds([], null, s).join())).size >= 4);
});

Deno.test('someone who borrowed before is asked what the last loan went on; the reason they gave stays with the team', () => {
   const loan: LastLoan = { loan_amount: '40', reason: 'School shoes\nfor my son', funded_at: '2026-11-19T17:30:00Z' };
   const ask = (l: LastLoan) => pickVideoQuestions({ docs: [], loan: l, seed: 'a', now: NOW });
   const q = ask(loan).find((x) => x.kind === 'last_loan');
   // 17:30 UTC is already the next day in the Philippines.
   assertEquals(q?.text.en, 'You got a $40 loan on 20 November. What did you spend it on?');
   assertEquals(q?.text.fil, 'Nakakuha ka ng $40 na loan noong Nobyembre 20. Saan mo ito ginastos?');
   assertEquals(q?.paper, 'Their request for that loan said: “School shoes for my son”.');
   assertEquals(paperCount(ask(loan)), 1);
   for (const bad of [
      null,
      {},
      { ...loan, reason: ' ' },
      { ...loan, loan_amount: 0 },
      { ...loan, funded_at: null },
      { ...loan, funded_at: '2026-06-01T00:00:00Z' }
   ])
      assertEquals(paperCount(ask(bad)), 0);
});

Deno.test('payslips: newest first, old ones left alone, a pay packet only while they can still remember it', () => {
   const at = (period_end: string, over: Record<string, unknown> = {}): PaperDoc => {
      const d = slip(over);
      return { ...d, extracted: { ...d.extracted, period_end } };
   };
   const all = (docs: PaperDoc[]) => Array.from({ length: 20 }, (_, i) => pick(docs, null, `s${i}`)).flat();
   // From August: not used at all.
   assertEquals(paperCount(all([at('2026-08-10')])), 0);
   // From October: the employer and the deductions, but not "what did you pay first with that money".
   const october = new Set(all([at('2026-10-15')]).map((q) => q.kind));
   assert(october.has('employer') && october.has('slip_deductions') && !october.has('slip_first_spent'));
   // Two slips: the newer one is asked about, whatever the order they were sent in.
   const two = all([at('2026-10-31', { net_pay: 9000, gross_pay: 12500 }), at('2026-11-30')]);
   assert(two.filter((q) => q.kind === 'slip_first_spent').every((q) => q.text.en.includes('₱16,500')));
});

Deno.test('a payslip whose own numbers do not fit together is not used', () => {
   for (const over of [
      { gross_pay: 60480.25, total_deductions: 20360.4, net_pay: 45250.7 },
      { gross_pay: 7120.4, total_deductions: null, net_pay: 8050.25 }
   ])
      assertEquals(paperCount(pick([slip(over)])), 0);
   // Centavos rounded away are fine.
   assertEquals(paperCount(pick([slip({ net_pay: 16490 })])), 2);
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
      payslip_month: { slips: [{ gross_pay: 8610.3, net_pay: 7520.4, employer: 'Sample Foods Inc', period_end: '2026-12-06' }] }
   };
   const qs = pick([], pre);
   assertEquals(qs.length, 3);
   assertEquals(paperCount(qs), 3);
   const cut = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].flatMap((s) => pick([], pre, s)).find((q) => q.kind === 'slip_deductions');
   assertEquals(cut?.text.en, 'One of your payslips says ₱8,610 before deductions and ₱7,520 take-home. What was taken off, and why?');
});

// ── the payslip line by line ────────────────────────────────────────────────────────────────────────────
const total = { deduction_lines: undefined, deduction_sections: [{ label: 'Total Deductions', amount: 3500 }] };
const scan = (deductions: Array<[string, number]>, over: Record<string, unknown> = {}): SlipScan => ({
   facts: { payslip: { gross_pay: 20000, net_pay: 16500, deductions: deductions.map(([label, amount]) => ({ label, amount })), ...over } }
});
const takenOff = (docs: PaperDoc[], scans: SlipScan[], pre: PreScreenFacts = null) =>
   ['a', 'b', 'c', 'd', 'e', 'f', 'g']
      .flatMap((seed) => pickVideoQuestions({ docs, pre, scans, seed, now: NOW }))
      .find((q) => q.kind === 'slip_deductions');

Deno.test('only the total was read: the lines come from the photo of the same payslip, biggest first', () => {
   const q = takenOff(
      [slip(total)],
      [
         scan([
            ['SSS', 900],
            ['Company store', 2600]
         ])
      ]
   );
   assertEquals(q?.paper, 'Payslip: ₱20,000 before deductions, ₱16,500 take-home, ₱3,500 taken off (Company store ₱2,600, SSS ₱900).');
   assert(!onlyTotalRead(q!));
   // The question itself still gives nothing away.
   assert(!q?.text.en.includes('Company store'));
});

Deno.test('lines that are another payslip, or do not come to what was taken off, are not used', () => {
   const none = 'Payslip: ₱20,000 before deductions, ₱16,500 take-home, ₱3,500 taken off (only the total was read, not the lines).';
   assertEquals(
      takenOff(
         [slip(total)],
         [
            scan(
               [
                  ['SSS', 900],
                  ['Company store', 2600]
               ],
               { net_pay: 15000 }
            )
         ]
      )?.paper,
      none
   );
   assertEquals(
      takenOff(
         [slip(total)],
         [
            scan([
               ['SSS', 900],
               ['SSS', 900],
               ['Company store', 2600]
            ])
         ]
      )?.paper,
      none
   );
   assertEquals(takenOff([slip(total)], [scan([['Total Deductions', 3500]]), { facts: 'x' }, {}])?.paper, none);
   assert(onlyTotalRead(takenOff([slip(total)], [])!));
   // Lines the paper already has are kept.
   assert(takenOff([slip()], [scan([['Other', 3500]])])?.paper.includes('Cash advance ₱2,600, SSS ₱900'));
});

Deno.test('a paper line with only the total is known for what it is, older ones too', () => {
   const q = (paper: string, kind = 'slip_deductions') => onlyTotalRead({ kind, paper });
   assert(q('Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (Total Deductions ₱1,000).'));
   assert(q('Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off.'));
   assert(!q('Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (SSS ₱400, Other Deductions ₱600).'));
   assert(!q('Payslip: ₱9,000 before deductions, ₱8,000 take-home, ₱1,000 taken off (Loan (store, weekly) ₱1,000).'));
   assert(!q('History: 25 November, +₱9,000.', 'money_in'));
});

Deno.test('a doubtful pre-screening read is left alone', () => {
   const pre: PreScreenFacts = {
      intake_reads: {
         gcash: { currency: 'PHP', warnings: ['two accounts'], history: { largest_in: [{ php: 2400, date: '2026-12-06', text: 'X' }] } },
         proof: { currency: 'USD', warnings: [], history: { largest_in: [{ php: 2400, date: '2026-12-06', text: 'X' }] } }
      }
   };
   assertEquals(paperCount(pick([], pre)), 0);
});

Deno.test('odd shapes never throw', () => {
   const odd = { extracted: { transactions: [{}, { date: '2026-12-01' }], payslip: { net_pay: 0 } }, flags: 'no' } as unknown as PaperDoc;
   assertEquals(pick([odd, { extracted: null }, {}], { intake_reads: { a: null, b: 'x' }, payslip_month: {} } as never).length, 3);
});

Deno.test('the same seed gives the same questions', () => {
   const docs = [
      slip(),
      history([
         ['2026-12-03', 8000, 'A'],
         ['2026-12-04', 7000, 'B'],
         ['2026-12-05', 6000, 'C'],
         ['2026-12-06', -5000, 'D']
      ])
   ];
   assertEquals(kinds(docs, null, 'x1'), kinds(docs, null, 'x1'));
   assert(
      new Set(
         Array.from({ length: 30 }, (_, i) =>
            pick(docs, null, `s${i}`)
               .map((q) => q.text.en)
               .join('|')
         )
      ).size > 4
   );
});

Deno.test('dates', () => {
   assertEquals(dayOf('2026-12-03'), { en: '3 December', fil: 'Disyembre 3' });
   assertEquals(dayOf('2026-02-31'), null);
   assertEquals(dayOf(null), null);
});
