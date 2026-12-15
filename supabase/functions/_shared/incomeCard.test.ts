// deno test --no-check -A supabase/functions/_shared/incomeCard.test.ts
// The proof-of-income card gives one answer. Made-up papers only.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { type CardEvidence, checkLines, type HistoryOnFile, honestChecks, missingProof, onFileLines, oneAnswer, payAccountGap, type PayslipOnCard, withMoneyOut, withPayAccountGap } from './incomeCard.ts';
import { buildSections } from './incomeDocs.ts';

const halfPayslip: CardEvidence = { months: 0.49, paySeenLanding: false, affordCompared: true, halfMonth: true };
const fullProof: CardEvidence = { months: 2.9, paySeenLanding: true, affordCompared: true, halfMonth: false };
const clean = () => buildSections([], { ok: true });
const status = (e: CardEvidence) => Object.fromEntries(honestChecks(clean(), e).map((c) => [c.key, c.status]));

Deno.test('half a month of pay: no tick for 2+ months or regular income', () => {
   const s = status(halfPayslip);
   assertEquals([s.recent, s.income], ['skip', 'skip']);
   assertEquals([s.readable, s.authentic, s.identity, s.unique, s.afford], ['pass', 'pass', 'pass', 'pass', 'pass']);
   const text = checkLines(honestChecks(clean(), halfPayslip));
   assertStringIncludes(text, '⚪ Recent and 2+ months: not shown yet: this covers about 2 weeks');
   assertStringIncludes(text, '⚪ Regular income: not shown yet: no pay seen arriving');
});

Deno.test('half a month of pay: the first line never says approve', () => {
   const line = oneAnswer('✅ Looks good — approve?', { looksGood: true, decided: false, missing: missingProof(halfPayslip) });
   assertEquals(line, '⏳ NOT PROVEN YET. Missing: the other payslip + their pay arriving in a bank or GCash');
});

Deno.test('a full proof keeps every tick and the normal first line', () => {
   assert(honestChecks(clean(), fullProof).every((c) => c.status === 'pass'));
   assertEquals(missingProof(fullProof), []);
   assertEquals(oneAnswer('✅ Looks good — approve?', { looksGood: true, decided: false, missing: [] }), '✅ Looks good — approve?');
});

Deno.test('a problem stays a problem, never softened to "not shown"', () => {
   const s = honestChecks(
      buildSections([{ code: 'no_regular_income', severity: 'orange', detail: 'x' }, { code: 'old_document', severity: 'red', detail: 'y' }], { ok: true }),
      halfPayslip
   );
   assertEquals(s.find((c) => c.key === 'income')?.status, 'warn');
   assertEquals(s.find((c) => c.key === 'recent')?.status, 'fail');
   assertStringIncludes(oneAnswer('⚠️ Needs your review', { looksGood: false, decided: false, missing: ['the other payslip'] }), '⚠️ Needs your review · Missing');
});

Deno.test('approved by a rule: still says what was missing', () => {
   const line = oneAnswer('✅ Approved automatically ($10 step)', { looksGood: true, decided: true, missing: missingProof({ ...fullProof, months: 0.9 }) });
   assertEquals(line, '✅ Approved automatically ($10 step)\n⚪ Income not proven yet. Missing: 2+ months of history');
});

Deno.test('nothing to compare with: affordability is not ticked', () => {
   assertEquals(status({ ...fullProof, affordCompared: false }).afford, 'skip');
   assertEquals(status({ ...fullProof, months: null }).recent, 'skip');
});

const bank: HistoryOnFile = {
   name: 'TestBank', from: '2026-11-01', to: '2026-11-30', currency: 'PHP', moneyIn: 53000, moneyOut: 52800, lowest: 1, accountLast4: '1234',
   deposits: [{ amount: 20000, text: 'Ana Sample Transfer' }, { amount: 5000, text: 'Ana Sample Transfer' }]
};
const slip: PayslipOnCard = { employer: 'SAMPLECO SOLUTIONS INC', net: 31700, accountLast4: '1234', joined: '24 Feb 2025', currency: 'PHP' };

Deno.test('money going out counts: spent it all = a warning, no history = not shown', () => {
   const afford = (h: HistoryOnFile[]) => withMoneyOut(honestChecks(clean(), fullProof), h).find((c) => c.key === 'afford');
   assertEquals(afford([bank])?.status, 'warn');
   assertStringIncludes(afford([bank])?.notes[0] ?? '', '₱52,800 of ₱53,000 went out again');
   assertEquals(afford([])?.status, 'skip');
   assertEquals(afford([{ ...bank, moneyOut: 30000 }])?.status, 'pass');
});

Deno.test('the payslip names an account whose history shows no salary', () => {
   assertStringIncludes(payAccountGap(slip, [bank]) ?? '', 'shows no deposit from SAMPLECO SOLUTIONS INC and none near ₱31,700');
   const shown = withPayAccountGap(honestChecks(clean(), halfPayslip), payAccountGap(slip, [bank]));
   assertEquals(shown.find((c) => c.key === 'income')?.status, 'warn');
   assertStringIncludes(checkLines(shown), '🟠 Regular income: Payslip pays into the account ending 1234');
});

Deno.test('no salary question when the pay is there, the account differs, or they were just hired', () => {
   assertEquals(payAccountGap(slip, [{ ...bank, deposits: [{ amount: 31650, text: 'Transfer' }] }]), null);
   assertEquals(payAccountGap(slip, [{ ...bank, deposits: [{ amount: 9000, text: 'SAMPLECO payroll' }] }]), null);
   assertEquals(payAccountGap(slip, [{ ...bank, accountLast4: '9999' }]), null);
   assertEquals(payAccountGap({ ...slip, joined: '20 Oct 2026' }, [bank]), null);
   assertEquals(payAccountGap({ ...slip, joined: null }, [bank]), null);
   assertEquals(payAccountGap(slip, [{ ...bank, from: '2026-11-20' }]), null);
});

Deno.test('a locked file says if they gave the password', () => {
   const line = (unlock: string | null, locked: boolean) => onFileLines([], [{ app: 'gcash', from: '2026-12-05', to: '2026-12-11', unlock, locked }])[0];
   // "locked" stays in the problems after a right password: opened wins.
   assertStringIncludes(line('typed', true), '🔓 GCash (2026-12-05 to 2026-12-11): opened with the password they typed');
   assertStringIncludes(line('failed', true), '🔒 GCash: STILL LOCKED');
   assertStringIncludes(line(null, true), 'STILL LOCKED');
   assertEquals(line(null, false), '📱 GCash (2026-12-05 to 2026-12-11): read');
});
