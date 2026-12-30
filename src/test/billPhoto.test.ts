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
   const kinds = (names: string[]) => names.map((n) => [n, billKindOf(n)]);
   const all = (names: string[], kind: string) => names.map((n) => [n, kind]);
   it('knows the companies by their own names', () => {
      const power = [
         'Meralco',
         'Manila Electric Company',
         'Visayan Electric',
         'MISAMIS ORIENTAL ELECTRIC COOPERATIVE',
         'MORESCO II',
         'CEBECO I',
         'BATELEC II',
         'PELCO III',
         'Davao Light and Power Co.',
         'MORE Power',
         'VECO',
         'CEPALCO',
         'ZAMECO II',
         'Negros Power',
         'Meralco Business Center',
         'Bohol Light Company',
         'Angeles Electric Corporation'
      ];
      expect(kinds(power)).toEqual(all(power, 'electricity'));
      const water = [
         'Maynilad Water Services',
         'Manila Water',
         'PrimeWater',
         'Prime Water Infrastructure',
         'Metro Cebu Water District',
         'Balibago Waterworks System'
      ];
      expect(kinds(water)).toEqual(all(water, 'water'));
      const net = [
         'Converge ICT Solutions Inc.',
         'PLDT Home',
         'Globe Telecom',
         'Globe',
         'Smart Communications',
         'Sky Cable',
         'Cignal TV',
         'DITO Telecommunity'
      ];
      expect(kinds(net)).toEqual(all(net, 'internet'));
   });
   it('a name that only sounds like one is never a utility, so it is never added up', () => {
      const not = [
         'Divine Light Academy',
         'Pacheco Apartment',
         'San Francesco School',
         'Light Residences',
         'Power Mac Center',
         'Meralco Employees Savings and Loan Association',
         'Waterfront Cebu City Hotel',
         'Living Water Christian School',
         'Smart Start Learning Center',
         'Globe Life Insurance',
         'Smart Padala',
         'Aqua Water Refilling Station',
         'Sample Lending Corp',
         'Power Fitness Gym',
         'Francisco Residence',
         'Jericho Dental',
         'Electric Fan Center',
         'Delco Auto',
         'NWOW Electric Bikes',
         'Toyo Electric Motors',
         'Electric Works Contractor',
         'Anteco Realty',
         'PLDT Employees Multi-Purpose Cooperative',
         'Crystal Clear Water Services',
         'Puregold Mart',
         'Eco Homes'
      ];
      expect(kinds(not)).toEqual(all(not, 'other'));
      expect([billKindOf(''), billKindOf(null)]).toEqual(['other', 'other']);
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
         notAsked: 'the other bills',
         leftAfterBills: null,
         leftAfterNeeds: 15000 - 1900 - 3000 - 1800
      });
   });
   it('the sign-up answer has internet in it: that bill is never taken off a second time', () => {
      const at = (amount: number, over: Record<string, unknown>) =>
         buildHouseholdBudget({
            user: {
               ...said(null),
               loan_checkin: {
                  sign_up: { bills: { none: false, amount } },
                  answers: { rent: { mode: 'pay', amount: 3000 }, debts: { has: 'no' } }
               }
            },
            income: null,
            goes: null,
            bills: photos(over)
         });
      const net = { biller: 'Converge ICT Solutions Inc.', amount_due: 1500 };
      expect(at(2500, net)).toMatchObject({
         billsUsed: { php: 2500, photo: null },
         internetPhp: null,
         billOver: false,
         leftAfterBills: 9500
      });
      expect(at(500, net)).toMatchObject({
         billsUsed: { php: 1500, photo: 'internet' },
         internetPhp: null,
         billOver: true,
         leftAfterBills: 10500
      });
      expect(at(500, {})).toMatchObject({ billsUsed: { php: 1800, photo: 'electricity' }, internetPhp: null, leftAfterBills: 10200 });
   });
   it('internet is a cost of its own, next to what they typed', () => {
      expect(sum(5000, { biller: 'Converge ICT Solutions Inc.', amount_due: 1094.03 })).toMatchObject({
         billsUsed: { php: 5000, photo: null },
         internetPhp: 1094,
         billOver: false,
         leftAfterBills: 15000 - 3000 - 5000 - 1094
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
   it('older months in the bill: only its own month goes into the sum, when the bill prints it', () => {
      const old = { amount_due: 9400, months_late: 3, this_month: 1900.4, unpaid_before: 7499.6 };
      expect(photos(old)[0]).toMatchObject({ behind: true, monthly: true, parts: { month: 1900, before: 7500 } });
      // what they said a month is about right, and the bill is still far higher
      expect(sum(1800, old)).toMatchObject({ billsUsed: { php: 1900, photo: 'electricity' }, billOver: false });
      expect(sum(1000, old)).toMatchObject({ billsUsed: { php: 1900, photo: 'electricity' }, billOver: true });
   });
   it.each([
      ['the two parts do not make the total', { this_month: 1900, unpaid_before: 2000 }],
      ['only one part is printed', { this_month: 1900 }],
      ['the parts are not numbers', { this_month: '1900', unpaid_before: 'a lot' }]
   ])('never trusts a part when %s: overdue is still said, nothing is added up', (_why, over) => {
      const bad = { amount_due: 9400, months_late: 3, ...over };
      expect(photos(bad)[0]).toMatchObject({ behind: true, monthly: false, parts: null });
      expect(sum(1000, bad)).toMatchObject({ billsUsed: { php: 1000, photo: null }, billOver: false });
   });
   it('only page 2 was sent: this month was read as the whole amount, so the older months are added', () => {
      const two = { amount_due: 1900.4, months_late: 2, this_month: 1900.4, unpaid_before: 7499.6 };
      expect(photos(two)[0]).toMatchObject({ amountPhp: 9400, behind: true, monthly: true, parts: { month: 1900, before: 7500 } });
      expect(photos({ ...two, months_late: null })[0]).toMatchObject({ amountPhp: 9400, behind: true });
      // the sum still takes only the bill's own month
      expect(sum(1800, two)).toMatchObject({ billsUsed: { php: 1900, photo: 'electricity' }, billOver: false });
      expect(billPhotoText(photos(two)[0])).toBe(
         'Electricity bill (Meralco): ₱9,400, due 20 Dec. ₱1,900 is this month, ₱7,500 was not paid before'
      );
   });
   it('nothing is added when the total is already whole, or the bill says nothing is late', () => {
      expect(photos({ amount_due: 9400, months_late: 3, this_month: 1900.4, unpaid_before: 7499.6 })[0].amountPhp).toBe(9400);
      expect(photos({ amount_due: 1900, months_late: 0, this_month: 1900, unpaid_before: 0 })[0].amountPhp).toBe(1900);
      expect(photos({ amount_due: 1900, months_late: 0, this_month: 1900, unpaid_before: 7500 })[0]).toMatchObject({
         amountPhp: 1900,
         parts: null
      });
      expect(photos({ amount_due: 1900, months_late: 2, this_month: 1900 })[0].amountPhp).toBe(1900);
   });
   it('not behind: nothing older, a few pesos left over, a kind we do not know, or a read too old to count', () => {
      const behind = (over: Record<string, unknown>) => photos(over)[0].behind;
      expect(behind({})).toBe(false);
      expect(behind({ months_late: null })).toBe(false);
      expect(behind({ amount_due: 1800, months_late: 1, this_month: 1780, unpaid_before: 20 })).toBe(false);
      expect(behind({ months_late: 2, biller: 'St. Sample School' })).toBe(false);
      expect(behind({ months_late: 2, read_on: '2026-09-01' })).toBe(false);
      expect(behind({ months_late: 0, amount_due: 5000, this_month: 1800, unpaid_before: 3200 })).toBe(true);
   });
   it('without a photo the sum is what it was', () => {
      const h = buildHouseholdBudget({ user: said({ none: false, amount: 1000 }), income: null, goes: null });
      expect(h).toMatchObject({ billsUsed: { php: 1000, photo: null }, billOver: false, leftAfterBills: 11000, leftAfterNeeds: 9100 });
   });
});

describe('billPhotosOf', () => {
   it('a medical paper is shown and never counted', () => {
      const p = billPhotosOf(
         [{ ...bill({ kind: 'hospital', biller: 'Sample Hospital', amount_due: 9000 }), key: 'need:loan_paper' }],
         null,
         NOW
      );
      expect(p).toHaveLength(1);
      expect(p[0]).toMatchObject({ kind: 'medical', monthly: false, amountPhp: 9000 });
      expect(billMonthOf(p)).toEqual({ utilityPhp: null, utility: null, internetPhp: null });
   });
   it('a utility bill sent for a medical loan goes by its company, and is still never counted', () => {
      const row = (kind: string, biller: string) => billPhotosOf([{ ...bill({ kind, biller }), key: 'need:loan_paper' }], null, NOW)[0];
      expect(row('other', 'Meralco')).toMatchObject({ kind: 'electricity', monthly: false });
      expect(row('other', 'Sample Shop')).toMatchObject({ kind: 'other', monthly: false });
      expect(row('hospital', 'Sample Hospital')).toMatchObject({ kind: 'medical', monthly: false });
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
      expect(billPhotoText(photos({ amount_due: 9400, months_late: 3, this_month: 1900, unpaid_before: 7500 })[0])).toBe(
         'Electricity bill (Meralco): ₱9,400, due 20 Dec. ₱1,900 is this month, ₱7,500 was not paid before'
      );
   });
   it('more than they typed needs both a real gap and a real share', () => {
      expect(billOverSaid(1299, 1000)).toBe(false);
      expect(billOverSaid(1300, 1000)).toBe(true);
      expect(billOverSaid(5600, 5000)).toBe(false);
      expect(billOverSaid(null, 0)).toBe(false);
      expect(billOverSaid(900, null)).toBe(false);
   });
});

// The loan form's "Your electric bill" row (20261217220000): sent as bill-elec-<id>.
describe('the electric bill row', () => {
   const path = 'u/evidence/bill-elec-1.jpg';
   const kindOf = (over: Record<string, unknown>) => photos(over)[0].kind;
   it('a company we do not know or could not read is still electricity, so it is taken off', () => {
      expect([kindOf({ path, biller: null }), kindOf({ path, biller: 'Sample Village Submeter' })]).toEqual(['electricity', 'electricity']);
      expect(billMonthOf(photos({ path, biller: null }))).toEqual({ utilityPhp: 1800, utility: 'electricity', internetPhp: null });
   });
   it('a name that is clearly something else goes by that name; the other row is as before', () => {
      expect([kindOf({ path, biller: 'Converge ICT' }), kindOf({ path, biller: 'St. Sample School' }), kindOf({ biller: null })]).toEqual([
         'internet',
         'other',
         'other'
      ]);
   });
   it('the bill this loan will pay sits next to it, and neither hides the other', () => {
      const loan = { ...bill({ biller: 'Converge ICT', amount_due: 1500 }), key: 'bills:loan_bill' };
      const both = billPhotosOf([bill({ path }), loan], null, NOW);
      expect(both.map((p) => p.kind)).toEqual(['electricity', 'internet']);
      expect(billMonthOf(both)).toEqual({ utilityPhp: 1800, utility: 'electricity', internetPhp: 1500 });
   });
});
