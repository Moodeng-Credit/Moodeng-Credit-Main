// The bill photo on the evidence card and in the money-left sum. Made-up people; company names as printed on real bills.
import { describe, expect, it } from 'vitest';

import { billKindOf, billMonthOf, billOverSaid, billPhotosOf } from '@/app/admin/scorecard/billPhoto';
import { billPhotoText } from '@/app/admin/scorecard/evidenceRows';
import { buildHouseholdBudget } from '@/app/admin/scorecard/householdBudget';

const NOW = Date.parse('2026-12-16T04:00:00Z');
const bill = (over: Record<string, unknown> = {}) => ({
   key: 'bills:bill',
   value: { readable: true, biller: 'Meralco', amount_due: 1800, due_date: '2026-12-20', months_late: 0, read_on: '2026-12-16', ...over }
});
const photos = (over: Record<string, unknown> = {}) => billPhotosOf([bill(over)], null, NOW);
const said = (bills: unknown) => ({
   about_kids: 0,
   about_others: 0,
   pay_answers: { gross: 18000, net: 15000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 },
   loan_checkin: { answers: { rent: { mode: 'pay', amount: 3000 }, debts: { has: 'no' }, ...(bills ? { bills } : {}) } }
});
const sum = (typed: number | 'none' | null, over: Record<string, unknown> = {}) =>
   buildHouseholdBudget({
      user: said(typed === null ? null : typed === 'none' ? { none: true, amount: null } : { none: false, amount: typed }),
      income: null,
      goes: null,
      bills: photos(over)
   });

describe('billKindOf', () => {
   it('goes by the company on the bill', () => {
      for (const b of [
         'Meralco',
         'Visayan Electric',
         'MISAMIS ORIENTAL ELECTRIC COOPERATIVE',
         'MORESCO II',
         'CEBECO',
         'Davao Light and Power Co.',
         'MORE Power'
      ])
         expect([b, billKindOf(b)]).toEqual([b, 'electricity']);
      for (const b of ['Maynilad Water Services', 'Manila Water', 'PrimeWater', 'Metro Cebu Water District'])
         expect([b, billKindOf(b)]).toEqual([b, 'water']);
      for (const b of ['Converge ICT Solutions Inc.', 'PLDT Home', 'Globe Telecom', 'Smart Communications', 'Sky Cable'])
         expect([b, billKindOf(b)]).toEqual([b, 'internet']);
      for (const b of ['St. Sample School', 'Sample Lending Corp', 'Smartmatic Rentals', '', null])
         expect([b, billKindOf(b)]).toEqual([b, 'other']);
   });
});

describe('the sum', () => {
   it('takes the electricity bill when it is more than they typed for water and electricity', () => {
      const h = sum(1000);
      expect(h).toMatchObject({ billsUsed: { php: 1800, photo: 'electricity' }, billOver: true, leftAfterBills: 15000 - 3000 - 1800 });
      // what they typed stays what they typed
      expect(h?.costs.billsPhp).toBe(1000);
   });
   it('keeps what they typed when the one bill is less: it was for water and electricity together', () => {
      expect(sum(2500)).toMatchObject({ billsUsed: { php: 2500, photo: null }, billOver: false, leftAfterBills: 15000 - 3000 - 2500 });
      expect(sum(1800)?.billsUsed).toEqual({ php: 1800, photo: null });
   });
   it('a little more is used, and is nothing to ask about', () => {
      expect(sum(1600)).toMatchObject({ billsUsed: { php: 1800, photo: 'electricity' }, billOver: false });
   });
   it('"someone else pays", but the bill is there: used, and asked about', () => {
      expect(sum('none')).toMatchObject({ billsUsed: { php: 1800, photo: 'electricity' }, billOver: true });
   });
   it('never asked: taken off as far as we know, and still said as not asked', () => {
      expect(sum(null)).toMatchObject({
         billsUsed: { php: 1800 },
         billOver: false,
         notAsked: 'bills',
         leftAfterBills: null,
         leftAfterNeeds: 15000 - 3000 - 3000 - 1800
      });
   });
   it('internet is a cost of its own, next to what they typed', () => {
      expect(sum(5000, { biller: 'Converge ICT Solutions Inc.', amount_due: 1082.04 })).toMatchObject({
         billsUsed: { php: 5000, photo: null },
         internetPhp: 1082,
         billOver: false,
         leftAfterBills: 15000 - 3000 - 5000 - 1082
      });
   });
   it.each([
      ['no amount read', { amount_due: null }],
      ['nothing to pay on it', { amount_due: 0 }],
      ['overdue: older months are in it', { months_late: 2 }],
      ['not known if overdue', { months_late: null }],
      ['older than 90 days', { read_on: '2026-09-01' }],
      ['no read date', { read_on: null }],
      ['a biller we do not know', { biller: 'St. Sample School' }],
      ['no biller', { biller: null }],
      ['an unreadable photo', { readable: false }],
      ['an odd amount', { amount_due: 'a lot' }]
   ])('never counts: %s', (_why, over) => {
      const h = sum(1000, over);
      expect(h).toMatchObject({ billsUsed: { php: 1000, photo: null }, internetPhp: null, billOver: false, leftAfterBills: 11000 });
   });
   it('without a photo the sum is what it was', () => {
      const h = buildHouseholdBudget({ user: said({ none: false, amount: 1000 }), income: null, goes: null });
      expect(h).toMatchObject({ bills: [], leftAfterBills: 11000, leftAfterNeeds: 8000 });
   });
});

describe('billPhotosOf', () => {
   it('a medical paper is shown and never counted', () => {
      const p = billPhotosOf([{ ...bill({ biller: 'Manila Water Hospital', amount_due: 9000 }), key: 'need:loan_paper' }], null, NOW);
      expect(p).toHaveLength(1);
      expect(p[0]).toMatchObject({ kind: 'medical', monthly: false, amountPhp: 9000 });
      expect(billMonthOf(p)).toEqual({ utilityPhp: null, utility: null, internetPhp: null });
   });
   it('the sign-up bill shows only when no other bill is there, and is never counted', () => {
      const reads = { bill: { readable: true, amount_due: 900, due_date: '2026-11-20', months_late: 0 } };
      expect(billPhotosOf([], reads, NOW)).toMatchObject([{ kind: 'other', from: 'sign_up', amountPhp: 900, monthly: false }]);
      expect(billPhotosOf([bill()], reads, NOW)).toHaveLength(1);
      expect(billPhotosOf(null, { bill: { readable: true } }, NOW)).toEqual([]);
      expect(billPhotosOf(null, null, NOW)).toEqual([]);
   });
});

describe('words', () => {
   it('says what is on the photo', () => {
      expect(billPhotoText(photos()[0])).toBe('Electricity bill (Meralco): ₱1,800, due 20 Dec');
      expect(billPhotoText(photos({ amount_due: 0, due_date: null })[0])).toBe('Electricity bill (Meralco): shows ₱0 to pay');
      expect(billPhotoText(photos({ amount_due: null })[0])).toBe('Electricity bill (Meralco): no amount read, due 20 Dec');
      expect(billPhotoText(photos({ months_late: 1 })[0])).toContain('1 month overdue');
   });
   it('more than they typed needs both a real gap and a real share', () => {
      expect(billOverSaid(1299, 1000)).toBe(false);
      expect(billOverSaid(1300, 1000)).toBe(true);
      expect(billOverSaid(5600, 5000)).toBe(false);
      expect(billOverSaid(null, 0)).toBe(false);
      expect(billOverSaid(900, null)).toBe(false);
   });
});
