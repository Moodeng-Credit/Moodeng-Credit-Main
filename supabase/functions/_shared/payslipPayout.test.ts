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
import {
   believedPayDate,
   historiesOf,
   isOtherBank,
   paidBankOf,
   paidToOf,
   payDateOf,
   payLandingOf,
   payslipsOf,
   type StoredRead
} from './payLanding.ts';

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
   assert(system.includes('"deduction_sections", "pay_date", "paid_to", "one_time_pay"}'), 'the keys in the payslip shape');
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
   // 2026-12-16: the second look answers null for what it was not asked to copy; that never wipes a good first read
   const nulls = pickRecheckedPayslip(doc.payslip!, { ...again, pay_date: null, paid_to: null });
   assertEquals([nulls.pay_date, nulls.paid_to], ['2026-12-05', 'GCash']);
   const own = pickRecheckedPayslip(doc.payslip!, { ...again, pay_date: '2026-12-10', paid_to: 'BDO' });
   assertEquals([own.pay_date, own.paid_to], ['2026-12-10', 'BDO']);
   const old = pickRecheckedPayslip({ ...again, total_deductions: 500 }, again) as Record<string, unknown>;
   assert(!('pay_date' in old) && !('paid_to' in old), 'an old read keeps its old shape');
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

// 2026-12-16 (Opus check). What is saved decides who is asked: pay_lands_from asks on "unclear" only with a payday 3 to 60
// days ago, and frees on "A history covers payday …"; "not_landed" always asks. So each case pins status, payday and words.
const SENT = '2026-12-14T02:00:00Z';
const slipRead = (payslip: Record<string, unknown>, over: Record<string, unknown> = {}, sent = SENT): StoredRead => ({
   source: 'doc',
   group: 'slip',
   extracted: normalizeExtracted({ ...raw(payslip), ...over }),
   created_at: sent
});
const gcashRead = (from: string, to: string, rows: Array<[string, number]> = [], sent = SENT): StoredRead => ({
   source: 'doc',
   group: 'history',
   extracted: normalizeExtracted({
      readable: true,
      doc_type: 'gcash_history',
      institution: 'GCash',
      currency: 'PHP',
      period_start: from,
      period_end: to,
      transactions: rows.map(([date, amount]) => ({ date, amount, description: 'Received from Tita Demo' }))
   }),
   created_at: sent
});
const landing = (slip: StoredRead, history: StoredRead, today = '2026-12-16') => {
   const r = payLandingOf(payslipsOf([slip]), historiesOf([history]), today);
   return [r.status, r.payday, r.detail.slice(0, 24)];
};

Deno.test('a pay date out of the pay period (a misread year or month) is not used: asked from the period end, as without one', () => {
   const gcash = gcashRead('2026-11-01', '2026-12-10');
   const asked = ['not_landed', '2026-11-30', 'Payslip net ₱9,000 (payd'];
   assertEquals(landing(slipRead({}), gcash), asked);
   for (const day of ['2025-12-05', '2026-01-05', '2027-01-05', '2025-11-30', '2026-11-15'])
      assertEquals(landing(slipRead({ pay_date: day }), gcash), asked, day);
   // the same for a date found in the fields of an older read
   for (const day of ['2025-12-05', '01/05/2026', 'Jan 5, 2027'])
      assertEquals(landing(slipRead({}, { fields: [{ key: 'pay_date', label: 'Pay Date', value: day }] }), gcash), asked, `fields ${day}`);
   // a misread pay_date never hides a good one in the fields
   assertEquals(
      payslipsOf([slipRead({ pay_date: '2025-12-05' }, { fields: [{ key: 'pay_date', label: 'Pay Date', value: '2026-12-05' }] })])[0]
         .pay_date,
      '2026-12-05'
   );
});

Deno.test('a relative’s ₱8,900 on a misread pay date is not the pay', () => {
   const r = landing(slipRead({ pay_date: '2026-11-05' }), gcashRead('2026-11-01', '2026-12-10', [['2026-11-05', 8900]]));
   assertEquals(r.slice(0, 2), ['not_landed', '2026-11-30']);
});

Deno.test('a pay date before the period end: "not landed" only when the period end says so too', () => {
   const period = { period_start: '2026-12-01', period_end: '2026-12-15' };
   const toThe15th = gcashRead('2026-11-10', '2026-12-15', [], '2026-12-16T02:00:00Z');
   const without = landing(slipRead({}, period), toThe15th);
   assertEquals(without.slice(0, 2), ['unclear', '2026-12-15']);
   for (const day of ['2026-12-01', '2026-12-05']) assertEquals(landing(slipRead({ pay_date: day }, period), toThe15th), without, day);
   // a history of the whole window after the period end: now both say so, and the payday kept is the period end
   const long = gcashRead('2026-11-10', '2026-12-28', [], '2026-12-28T02:00:00Z');
   assertEquals(landing(slipRead({ pay_date: '2026-12-05' }, period), long, '2026-12-28').slice(0, 2), ['not_landed', '2026-12-15']);
   // paid early and there: landed, as before
   const paid = gcashRead('2026-11-10', '2026-12-15', [['2026-12-14', 8950]]);
   assertEquals(landing(slipRead({ pay_date: '2026-12-14' }, period), paid).slice(0, 2), ['landed', '2026-12-14']);
});

// 2026-12-16 (third check): an honest borrower must never be held by these rules.
Deno.test('sent the day before a late payday: the pay that came that day is the pay', () => {
   const oct = { period_start: '2026-10-01', period_end: '2026-10-15' };
   const slip = slipRead({ pay_date: '2026-10-31' }, oct, '2026-10-30T02:00:00Z');
   const paid = gcashRead('2026-10-01', '2026-11-15', [['2026-10-31', 9000]], '2026-11-15T02:00:00Z');
   assertEquals(landing(slip, paid, '2026-11-16').slice(0, 2), ['landed', '2026-10-31']);
   // before the pay is due: nothing to say yet
   const early = gcashRead('2026-10-01', '2026-10-30', [], '2026-10-30T02:00:00Z');
   assertEquals(landing(slip, early, '2026-10-30')[0], 'unclear');
});

Deno.test('no first day of the period, or the same as the last: the printed pay date still finds the pay', () => {
   const gcash = gcashRead('2026-11-01', '2026-12-10', [['2026-11-25', 9000]]);
   for (const start of [null, '2026-11-30'])
      assertEquals(
         landing(slipRead({ pay_date: '2026-11-25' }, { period_start: start, period_end: '2026-11-30' }), gcash)[0],
         'landed',
         String(start)
      );
});

Deno.test('a pay date inside the period never hides a missing pay', () => {
   const nov = { period_start: '2026-11-01', period_end: '2026-11-15' };
   const gcash = gcashRead('2026-11-08', '2026-11-30');
   const without = landing(slipRead({}, nov), gcash);
   assertEquals(without.slice(0, 2), ['not_landed', '2026-11-15']);
   assertEquals(landing(slipRead({ pay_date: '2026-11-05' }, nov), gcash), without);
});

Deno.test('paid 46 to 62 days after the period end: found when it is there, never the reason to ask', () => {
   const sep = { period_start: '2026-09-16', period_end: '2026-09-30' };
   const paid = gcashRead('2026-10-20', '2026-12-10', [['2026-11-25', 9000]]);
   assertEquals(landing(slipRead({ pay_date: '2026-11-25' }, sep), paid)[0], 'landed');
   // the pay is not there, or the date is a year off: exactly as without a pay date
   const none = gcashRead('2026-10-20', '2026-12-10');
   assertEquals(landing(slipRead({ pay_date: '2026-11-25' }, sep), none), landing(slipRead({}, sep), none));
   assertEquals(landing(slipRead({ pay_date: '2027-11-25' }, sep), paid), landing(slipRead({}, sep), paid));
});

Deno.test('a period end one day past the month is its last day, not a lost payslip', () => {
   const paid = gcashRead('2026-11-01', '2026-12-10', [['2026-11-30', 9000]]);
   assertEquals(landing(slipRead({}, { period_end: '2026-11-31' }), paid)[0], 'landed');
   assertEquals(payslipsOf([slipRead({}, { period_end: '2026-13-31' })]).length, payslipsOf([slipRead({}, { period_end: null })]).length);
});

Deno.test('December to January, "Jan 5" printed with no year', () => {
   const period = { period_start: '2026-12-16', period_end: '2026-12-31' };
   const of = (payslip: Record<string, unknown>, fields: unknown[] = []) =>
      payslipsOf([slipRead(payslip, { ...period, fields }, '2027-01-02T02:00:00Z')])[0].pay_date ?? null;
   assertEquals(of({ pay_date: '2027-01-05' }), '2027-01-05', 'the right year, though still to come when it was sent');
   assertEquals(of({ pay_date: '2026-01-05' }), null, 'the wrong year: the period end is the payday');
   assertEquals(of({}, [{ key: 'pay_date', label: 'Pay Date', value: 'Jan 5' }]), null, 'no year is never guessed');
   // all three find a pay that came on 5 Jan (within 10 days of the period end)
   for (const day of ['2027-01-05', '2026-01-05', null]) {
      const history = gcashRead('2026-12-01', '2027-01-12', [['2027-01-05', 9000]], '2027-01-13T02:00:00Z');
      assertEquals(landing(slipRead({ pay_date: day }, period), history, '2027-01-13')[0], 'landed', String(day));
   }
});

Deno.test('believedPayDate: the edges', () => {
   const of = (day: string, start: string | null = '2026-11-16', sent: string | null = null) =>
      believedPayDate(day, start, '2026-11-30', sent) === day;
   assertEquals([of('2026-11-16'), of('2026-11-15'), of('2027-01-14'), of('2027-01-15')], [true, false, true, false]);
   // no usable first day: a month before the period end
   assertEquals(
      [of('2026-11-25', null), of('2026-10-29', null), of('2026-11-29', '2026-12-30'), of('2026-11-25', '2026-11-30')],
      [true, false, true, true]
   );
   // more than a week ahead of the day it was sent: only up to 15 days after the period end
   assertEquals(
      [
         of('2026-12-15', '2026-11-16', '2026-12-01'),
         of('2026-12-16', '2026-11-16', '2026-12-01'),
         of('2026-12-16', '2026-11-16', '2026-12-16'),
         // sent the day before payday
         of('2026-12-16', '2026-11-16', '2026-12-15'),
         // "5 Jan 2027" on a November payslip sent on 14 December
         of('2027-01-05', '2026-11-16', '2026-12-14')
      ],
      [true, false, true, true, false]
   );
});

Deno.test('"paid to" is a bank only when the text is a bank’s name, not a person or employer that contains one', () => {
   const banks: Array<[string, string]> = [
      ['BDO', 'BDO'],
      ['BDO Unibank, Inc.', 'BDO'],
      ['Banco De Oro', 'BDO'],
      ['BPI 1234-5678-90', 'BPI'],
      ['BPI Makati Branch', 'BPI'],
      ['Bank of the Phil. Islands', 'BPI'],
      ['GCash (Mynt)', 'GCash'],
      ['G-Xchange Inc', 'GCash'],
      ['SMART Maya', 'Maya'],
      ['Maya Bank Inc', 'Maya'],
      ['Metropolitan Bank & Trust Co.', 'Metrobank'],
      ['China Bank Savings', 'Chinabank'],
      ['RCBC DiskarTech', 'RCBC'],
      ['UnionBank of the Phils', 'UnionBank']
   ];
   for (const [text, bank] of banks) assertEquals(paidBankOf(text), bank, text);
   const gcash = gcashRead('2026-11-01', '2026-12-10');
   for (const text of [
      'Maya Santos',
      'Maya’s Kitchen',
      "Maya's Kitchen",
      'CBC Manpower Services',
      'LBP Service Corp',
      'BDO / GCash',
      'GCash or BDO',
      'Bank',
      'Payroll account'
   ]) {
      assertEquals(paidBankOf(text), null, text);
      assert(!isOtherBank(text, 'GCash') && !isOtherBank(text, 'BPI'), text);
      // and the borrower is still asked where the pay arrives
      assertEquals(landing(slipRead({ paid_to: text }), gcash).slice(0, 2), ['not_landed', '2026-11-30'], text);
   }
   assertEquals(landing(slipRead({ paid_to: 'BDO Unibank, Inc.' }), gcash), ['unclear', '2026-11-30', 'The payslip says it is p']);
});

Deno.test('odd stored reads never throw', () => {
   const gcash = gcashRead('2026-11-01', '2026-12-10');
   const odd = (over: Record<string, unknown>): StoredRead => ({
      source: 'doc',
      group: 'slip',
      created_at: SENT,
      extracted: { doc_type: 'payslip', period_end: '2026-11-30', payslip: { net_pay: 9000 }, ...over } as never
   });
   for (const over of [
      { fields: [null] },
      { fields: 'abc' },
      { fields: { key: 'pay_date' } },
      { payslip: { net_pay: 9000, pay_date: '2026-99-99', paid_to: 5 } },
      { fields: [{ key: 'pay_date', label: 'Pay date', value: '2026-02-31' }] }
   ])
      assertEquals(landing(odd(over), gcash).slice(0, 2), ['not_landed', '2026-11-30'], JSON.stringify(over));
   assertEquals(landing(odd({ period_end: '2026-99-99' }), gcash)[0], 'no_payslip');
});
