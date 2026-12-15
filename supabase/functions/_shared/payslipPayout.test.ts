import { assert, assertEquals } from 'https://deno.land/std@0.168.0/testing/asserts.ts';

import {
   type Extracted,
   normalizeExtracted,
   paidToOrNull,
   payDateOrNull,
   pickRecheckedPayslip,
   readerSystem,
   withoutScanExtras
} from './incomeDocs.ts';
import { historiesOf, paidToOf, payDateOf, payLandingOf, payslipsOf, type StoredRead } from './payLanding.ts';

// 2026-12-15: every payslip read is asked for its printed pay date and the bank or wallet it pays into (payLanding.ts
// rule 3c). Made-up documents only.

const raw = (payslip: Record<string, unknown>) => ({
   readable: true,
   doc_type: 'payslip',
   currency: 'PHP',
   period_start: '2026-11-16',
   period_end: '2026-11-30',
   payslip: { employer: 'Bright Bakery Inc', gross_pay: 10000, total_deductions: 1000, net_pay: 9000, deduction_sections: [], ...payslip }
});

Deno.test('the reader is asked for both, as optional values, name only, never guessed', () => {
   const system = readerSystem();
   assert(system.includes('"deduction_sections", "pay_date", "paid_to"}'), 'both keys in the payslip shape');
   assert(
      system.includes(
         'pay_date: the pay date, payout date or date credited printed on the payslip, as YYYY-MM-DD; null when none is printed'
      )
   );
   assert(system.includes('the name only, never an account number; null when not printed'));
});

Deno.test('kept when sent: a real date, the bank name without digits; anything else null', () => {
   const p = normalizeExtracted(raw({ pay_date: '2026-12-05', paid_to: 'BDO SA ****1234' })).payslip;
   assertEquals([p?.pay_date, p?.paid_to], ['2026-12-05', 'BDO']);
   const odd = normalizeExtracted(raw({ pay_date: 'Dec 5', paid_to: '0012-3456-78' })).payslip;
   assertEquals([odd?.pay_date, odd?.paid_to], [null, null]);
   assertEquals(
      [payDateOrNull('2026-02-30'), payDateOrNull('1999-12-31'), payDateOrNull(null), payDateOrNull('2026-12-05 ')],
      [null, null, null, '2026-12-05']
   );
   assertEquals(
      [paidToOrNull('GCash'), paidToOrNull('null'), paidToOrNull('N/A'), paidToOrNull('Security Bank payroll account')],
      ['GCash', null, null, 'Security Bank']
   );
});

Deno.test('an old read (no keys sent) keeps exactly its old shape', () => {
   const p = normalizeExtracted(raw({})).payslip as Record<string, unknown>;
   assert(!('pay_date' in p) && !('paid_to' in p));
});

Deno.test('they go to the Documents page copy too (not scan-only), and survive a recheck', () => {
   const doc = normalizeExtracted(raw({ pay_date: '2026-12-05', paid_to: 'GCash' })) as Extracted;
   const kept = withoutScanExtras({ ...doc, payslip: { ...doc.payslip!, hire_date: null } });
   assertEquals([kept.payslip?.pay_date, kept.payslip?.paid_to], ['2026-12-05', 'GCash']);
   const again = { employer: 'Bright Bakery Inc', gross_pay: 10000, total_deductions: 1000, net_pay: 9000, deduction_sections: [] };
   const picked = pickRecheckedPayslip(doc.payslip!, again);
   assertEquals([picked.pay_date, picked.paid_to], ['2026-12-05', 'GCash']);
});

Deno.test('payLanding reads them first, the fields after (older reads)', () => {
   const doc = normalizeExtracted(raw({ pay_date: '2026-12-10', paid_to: 'BDO' })) as Extracted;
   assertEquals([payDateOf(doc), paidToOf(doc)], ['2026-12-10', 'BDO']);
   const old = {
      ...normalizeExtracted(raw({})),
      fields: [{ key: 'pay_date', label: 'Pay Date', value: '2026-12-09', page: 1, source_text: '' }]
   } as Extracted;
   assertEquals([payDateOf(old), paidToOf(old)], ['2026-12-09', null]);
   // "None" / "Cash" as the reader's paid_to: no account named (never "another bank")
   for (const none of ['None', 'Cash', 'unknown'])
      assertEquals(paidToOf({ ...doc, payslip: { ...doc.payslip!, paid_to: none } } as Extracted), null, none);
   // used by the landing: paid 10 Dec into BDO; only a GCash history around payday = unclear (not "not landed")
   const read = (e: Extracted): StoredRead => ({ source: 'doc', group: crypto.randomUUID(), extracted: e });
   const gcash = {
      ...normalizeExtracted({
         readable: true,
         doc_type: 'gcash_history',
         institution: 'GCash',
         currency: 'PHP',
         period_start: '2026-11-01',
         period_end: '2026-12-20'
      }),
      transactions: [{ date: '2026-12-10', description: 'Received', amount: 500, balance: null, page: 1, source_text: '' }]
   } as Extracted;
   const r = payLandingOf(payslipsOf([read(doc)]), historiesOf([read(gcash)]));
   assertEquals([r.status, r.payday], ['unclear', '2026-12-10']);
});
