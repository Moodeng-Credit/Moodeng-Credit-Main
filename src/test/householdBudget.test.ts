// The scorecard's household line: family size, basics, what pay leaves, and the one review flag. Made-up people.
import { describe, expect, it } from 'vitest';

import { buildHouseholdBudget, householdText, NEEDS_PER_PERSON_PHP, slipsPerMonth } from '@/app/admin/scorecard/householdBudget';
import type { IncomePicture } from '@/app/admin/scorecard/incomePicture';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';

const income = (net: number | null, periodDays: number | null = 15, currency = 'PHP'): IncomePicture =>
   ({
      payslip:
         net == null
            ? null
            : { net, gross: net * 1.2, periodDays, taken: 0.17, bar: [], detail: 'total', lenders: [], employer: null, period: null },
      payslipUnreadable: false,
      landing: null,
      history: null,
      agree: null,
      missing: [],
      currency
   }) as IncomePicture;

const goes = (outPhp: number, days: number | null = 30, kinds: Array<[string, number]> = []): MoneyGoes =>
   ({
      paper: 'GCash history',
      days,
      lines: 20,
      outPhp,
      kinds: kinds.map(([kind, php]) => ({ kind, label: kind, php, share: php / outPhp })),
      recipients: [],
      asks: 0,
      currency: 'PHP'
   }) as MoneyGoes;

const alone = { about_kids: 0, about_others: 0 };

describe('slipsPerMonth', () => {
   it('reads monthly, half-month and weekly payslips, and nothing else', () => {
      expect(slipsPerMonth(30)).toBe(1);
      expect(slipsPerMonth(15)).toBe(2);
      expect(slipsPerMonth(7)).toBeCloseTo(4.33, 2);
      expect(slipsPerMonth(null)).toBeNull();
      expect(slipsPerMonth(21)).toBeNull();
   });
});

describe('buildHouseholdBudget', () => {
   it('says nothing when family was never answered and there is no payslip', () => {
      expect(buildHouseholdBudget({ user: {}, income: income(null), goes: null })).toBeNull();
      expect(buildHouseholdBudget({ user: null, income: null, goes: null })).toBeNull();
   });

   it('counts them, kids and others, and takes basics off a month of pay', () => {
      const b = buildHouseholdBudget({ user: { about_kids: 2, about_others: '1' }, income: income(9000), goes: null });
      expect(b).toMatchObject({
         kids: 2,
         others: 1,
         people: 4,
         payMonth: 18000,
         needsPhp: 4 * NEEDS_PER_PERSON_PHP,
         leftAfterNeeds: 6000,
         flag: null
      });
   });

   it('keeps kids but no sums when the other people were never asked (signed up before the card asked)', () => {
      const b = buildHouseholdBudget({ user: { about_kids: 3, about_others: null }, income: income(9000), goes: goes(18000) });
      expect(b).toMatchObject({ kids: 3, others: null, people: null, needsPhp: null, leftAfterNeeds: null, flag: null });
   });

   it('flags someone alone whose whole pay goes out', () => {
      const b = buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(18500, 30, [['lender', 2000]]) });
      expect(b?.flag?.sparePhp).toBe(15000);
      expect(b?.flag?.text).toContain('₱18,000 pay after deductions');
      expect(b?.flag?.text).toContain('Ask where it goes');
      expect(b?.flag?.known).toBe('₱2,000 of it went to lenders');
   });

   it('never flags a person with a family, however little is left', () => {
      for (const user of [
         { about_kids: 1, about_others: 0 },
         { about_kids: 0, about_others: 1 },
         { about_kids: 5, about_others: 5 }
      ]) {
         expect(buildHouseholdBudget({ user, income: income(9000), goes: goes(18500) })?.flag).toBeNull();
      }
      const big = buildHouseholdBudget({ user: { about_kids: 5, about_others: 5 }, income: income(9000), goes: goes(18500) });
      expect(big?.leftAfterNeeds).toBe(18000 - 11 * NEEDS_PER_PERSON_PHP);
   });

   it('does not flag someone alone who keeps some of their pay', () => {
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(12000) })?.flag).toBeNull();
   });

   it('does not count money moved to their own accounts as going out', () => {
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(18500, 30, [['own', 6000]]) })?.flag).toBeNull();
   });

   it('does not flag pay that barely covers one person', () => {
      expect(buildHouseholdBudget({ user: alone, income: income(2200), goes: goes(4400) })?.flag).toBeNull();
   });

   it('needs a month of history, a payslip with known days, and pesos', () => {
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(9000, 12) })?.flag).toBeNull();
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(18500, null) })?.flag).toBeNull();
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: null })?.flag).toBeNull();
      expect(buildHouseholdBudget({ user: alone, income: income(9000, null), goes: goes(18500) })).toMatchObject({
         payMonth: null,
         flag: null
      });
      expect(buildHouseholdBudget({ user: alone, income: income(9000, 15, 'IDR'), goes: goes(18500) })).toMatchObject({
         payMonth: null,
         flag: null
      });
   });

   it('scales a shorter history to 30 days', () => {
      expect(buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(15000, 25) })?.outMonth).toBe(18000);
   });

   it('ignores answers that are not a count', () => {
      expect(buildHouseholdBudget({ user: { about_kids: 'many', about_others: -1 }, income: income(9000), goes: null })).toMatchObject({
         kids: null,
         others: null,
         people: null
      });
   });
});

describe('householdText', () => {
   it('reads as the team says it', () => {
      expect(householdText({ kids: 0, others: 0, people: 1 })).toBe('Just them');
      expect(householdText({ kids: 2, others: 1, people: 4 })).toBe('Them + 2 kids + 1 other = 4 people');
      expect(householdText({ kids: 1, others: 0, people: 2 })).toBe('Them + 1 kid = 2 people');
      expect(householdText({ kids: 5, others: 2, people: 8 })).toBe('Them + 5 or more kids + 2 others = at least 8 people');
      expect(householdText({ kids: 2, others: null, people: null })).toBeNull();
   });
});
