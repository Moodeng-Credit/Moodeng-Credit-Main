// deno test --no-check --node-modules-dir=none supabase/functions/_shared/checkRefresh.test.ts
// Made-up people and amounts.
import { assert, assertEquals, assertStringIncludes } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import { correctedPayFlag, type RefreshDoc } from './checkRefresh.ts';
import type { Extracted, Flag } from './incomeDocs.ts';

const ex = (o: Partial<Extracted>): Extracted => ({
   readable: true, unreadable_reason: null, doc_type: 'payslip', holder_name: 'Maria Cruz', institution: 'Acme', currency: 'PHP', period_start: '2026-11-01',
   period_end: '2026-11-30', opening_balance: null, closing_balance: null, payslip: null, fields: [], transactions: [], visual_anomalies: [], ...o
});
const slip = (net: number) => ex({ payslip: { employer: 'Acme', gross_pay: 30000, total_deductions: 5000, net_pay: net } });
const hist = (amount: number) =>
   ex({ doc_type: 'bank_statement', institution: 'Bank', period_end: '2026-12-12', transactions: [{ date: '2026-11-10', description: 'in', amount, balance: null, page: 1, source_text: '' }] });
const no: Flag = { code: 'salary_not_landed', severity: 'orange', detail: 'old' };
const row = (id: string, extracted: Extracted, flags: Flag[] = [], ai_note: string | null = null): RefreshDoc => ({ id, user_id: 'u', extracted, flags, ai_note });

Deno.test('pay that did land: the flag turns and the note says so first, keeping the verdict in front', () => {
   const r = correctedPayFlag(row('a', slip(25000), [no, no], 'LEND (lend, lend, lend): Net pay isn’t seen landing. Ask: Where?'), [row('b', hist(25000))], '2026-12-15');
   assert(r);
   assertEquals(r.flags.map((f) => f.code), ['salary_landed']);
   assert(r.ai_note!.startsWith('LEND (lend, lend, lend): Checked again 15 Dec: Payslip net pay 25000 landed on 2026-11-10'));
   assertStringIncludes(r.ai_note!, ' Ask: Where?');
});

Deno.test('still not there: nothing changes', () => {
   assertEquals(correctedPayFlag(row('a', slip(25000), [no]), [row('b', hist(9000))], '2026-12-15'), null);
   assertEquals(correctedPayFlag(row('a', slip(25000), []), [row('b', hist(25000))], '2026-12-15'), null);
});

Deno.test('the flag stood on a misread payslip: it goes, other flags stay, the list is never empty', () => {
   const other: Flag = { code: 'short_history', severity: 'info', detail: 'x' };
   const misread = [row('p', slip(90000))];
   assertEquals(correctedPayFlag(row('h', hist(9000), [no, other]), misread, '2026-12-15')?.flags.map((f) => f.code), ['salary_not_checked', 'short_history']);
   assertEquals(correctedPayFlag(row('h', hist(9000), [no]), misread, '2026-12-15')?.flags.length, 1);
});

Deno.test('the card: its findings list, its named checks and "doesn\'t fit" lose the old sentence too', () => {
   const old = "Payslip net pay 25000 (period ending 2026-11-30) doesn't show up in Bank around payday — paid in cash, or the payslip isn't theirs.";
   const story: Flag = { code: 'story_mismatch', severity: 'orange', detail: "Doesn't fit across their answers: Payslip net pay not seen landing in Bank · Says full-time, bank shows no regular pay" };
   const doc: RefreshDoc = {
      ...row('a', slip(25000), [story], 'LEND (lend, lend, lend): Checked again 14 Dec: fixed. Rest'),
      memo: `payslip\n🟠 ${old}\n🟠 ${old}\nScore 65`,
      checks: [
         { key: 'readable', label: 'Readable', status: 'pass', notes: [] },
         { key: 'income', label: 'Regular income', status: 'warn', notes: [old, old] },
         { key: 'consistent', label: 'Story fits across sources', status: 'warn', notes: ['Payslip net pay not seen landing in Bank', 'Says full-time, bank shows no regular pay'] }
      ]
   };
   const r = correctedPayFlag(doc, [row('b', hist(25000))], '2026-12-15');
   assert(r);
   assertEquals(r.memo, 'payslip\n✅ Payslip net pay 25000 landed on 2026-11-10 in Bank\nScore 65');
   assertEquals(r.checks?.map((c) => [c.key, c.status, c.notes.length]), [['readable', 'pass', 0], ['income', 'pass', 1], ['consistent', 'warn', 1]]);
   assertEquals(r.flags.map((f) => f.code), ['salary_landed', 'story_mismatch']);
   assertEquals(r.flags[1].detail, "Doesn't fit across their answers: Says full-time, bank shows no regular pay");
   // The note already says it was checked again: not said twice.
   assertEquals(r.ai_note, doc.ai_note);
   // Done once, it is not picked up again.
   assertEquals(correctedPayFlag({ ...doc, ...r }, [row('b', hist(25000))], '2026-12-16'), null);
});
