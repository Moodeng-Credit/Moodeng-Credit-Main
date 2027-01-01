// The scorecard's household line: family size, basics, what pay leaves, and the one review flag. Made-up people.
import { describe, expect, it } from 'vitest';

import {
   basicsPhp,
   buildHouseholdBudget,
   costsTakenText,
   homeCostsOf,
   householdText,
   payGapOf,
   slipsPerMonth
} from '@/app/admin/scorecard/householdBudget';
import {
   type BarPart,
   buildIncomePicture,
   type IncomePicture,
   type PayslipsTotal,
   type PictureDoc
} from '@/app/admin/scorecard/incomePicture';
import type { MoneyGoes } from '@/app/admin/scorecard/moneyGoes';

import { monthOfPayslips } from '../../supabase/functions/_shared/payLanded';

const income = (net: number | null, periodDays: number | null = 15, currency = 'PHP'): IncomePicture =>
   ({
      payslip:
         net == null
            ? null
            : {
                 net,
                 gross: net * 1.2,
                 periodDays,
                 taken: 0.17,
                 bar: [],
                 detail: 'total',
                 lenders: [],
                 employer: null,
                 period: null,
                 periodStart: null
              },
      payslips: [],
      payslipsMonth: null,
      monthShort: null,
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

describe('basics for a month', () => {
   it('are a range, and each further person counts as 70% of the first', () => {
      expect([1, 2, 3, 5].map(basicsPhp)).toEqual([
         { low: 1900, high: 3000 },
         { low: 3230, high: 5100 },
         { low: 4560, high: 7200 },
         { low: 7220, high: 11400 }
      ]);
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
         // Basics for 4. Nobody asked who is in school: from nothing to ₱900 for each of the 2.
         kidsInSchool: null,
         needsPhp: 5890,
         needsHighPhp: 9300 + 1800,
         leftAfterNeeds: 12110,
         leftAfterNeedsLow: 6900,
         flag: null
      });
   });

   it('counts them and the kids, as “at least”, when the other people were never asked', () => {
      const b = buildHouseholdBudget({ user: { about_kids: 3, about_others: null }, income: income(9000), goes: goes(18000) });
      expect(b).toMatchObject({
         kids: 3,
         others: null,
         people: null,
         peopleMin: 4,
         needsPhp: 5890,
         needsAtLeast: true,
         leftAfterNeeds: 12110,
         leftAfterNeedsLow: 6000,
         flag: null
      });
   });

   it('both answered: the least is the number itself, and nothing is “at least”', () => {
      const b = buildHouseholdBudget({ user: { about_kids: 2, about_others: 1 }, income: income(9000), goes: null });
      expect(b).toMatchObject({ people: 4, peopleMin: 4, needsAtLeast: false });
   });

   it('no kids and the other people never asked: basics for one, but never the flag for someone alone', () => {
      const b = buildHouseholdBudget({ user: { about_kids: 0, about_others: null }, income: income(9000), goes: goes(18500) });
      expect(b).toMatchObject({
         people: null,
         peopleMin: 1,
         needsPhp: 1900,
         needsHighPhp: 3000,
         needsAtLeast: true,
         leftAfterNeeds: 16100,
         leftAfterNeedsLow: 15000,
         flag: null
      });
   });

   it('kids never answered: no family size and no basics', () => {
      const b = buildHouseholdBudget({ user: { about_kids: null, about_others: 2 }, income: income(9000), goes: null });
      expect(b).toMatchObject({ people: null, peopleMin: null, needsPhp: null, needsAtLeast: false, leftAfterNeeds: null });
   });

   it('flags someone alone whose whole pay goes out', () => {
      const b = buildHouseholdBudget({ user: alone, income: income(9000), goes: goes(18500, 30, [['lender', 2000]]) });
      expect(b?.flag?.sparePhp).toBe(15000);
      expect(b?.flag?.text).toContain('all of it goes out: about ₱18,000 pay after deductions');
      expect(b?.flag?.text).toContain('Ask where it goes');
      // The sentence is a sum: the pay is everything named after it, added up.
      const [pay, , ...rest] = [...(b?.flag?.text ?? '').matchAll(/₱([\d,]+)/g)].map((m) => Number(m[1].replace(/,/g, '')));
      expect(rest.reduce((a, n) => a + n, 0)).toBe(pay);
      expect(b?.flag?.known).toBe('₱2,000 of it went to lenders');
   });

   it('school only for the children in school, once they said how many', () => {
      const of = (over: object) =>
         buildHouseholdBudget({ user: { about_kids: 3, about_others: 0, ...over }, income: income(9000), goes: null });
      const at = { about_kids_in_school_at: '2027-01-05T00:00:00Z' };
      expect(of({ about_kids_in_school: 2, ...at })).toMatchObject({ kidsInSchool: 2, needsPhp: 5890 + 600, needsHighPhp: 9300 + 1800 });
      expect(of({ about_kids_in_school: 0, ...at })).toMatchObject({ kidsInSchool: 0, needsPhp: 5890, needsHighPhp: 9300 });
      // More than the kids they have, or another number of kids since: open again, as if never asked.
      expect(of({ about_kids_in_school: 4, ...at })).toMatchObject({ kidsInSchool: null, needsPhp: 5890, needsHighPhp: 9300 + 2700 });
      const change = (day: string, kids_was: number) => ({
         family_changes: [{ kids_was, others_was: 0, kids: 3, others: 1, at: `2027-01-${day}T00:00:00Z` }]
      });
      expect(of({ about_kids_in_school: 2, ...at, ...change('07', 2) })?.kidsInSchool).toBeNull();
      expect(of({ about_kids_in_school: 2, ...at, ...change('07', 3) })?.kidsInSchool).toBe(2);
      expect(of({ about_kids_in_school: 2, ...at, ...change('03', 2) })?.kidsInSchool).toBe(2);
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
      expect(big?.leftAfterNeeds).toBe(18000 - 15200);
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

describe('the "Your pay" card on the scorecard', () => {
   const pay = (over: Record<string, unknown> = {}) => ({
      gross: 20000,
      net: 17000,
      loans: [],
      loan_month: 0,
      months_left: null,
      advance: 0,
      paluwagan: 0,
      remit: 0,
      ...over
   });

   it('uses what they said they receive when there is no payslip, and takes off what they send', () => {
      const b = buildHouseholdBudget({
         user: { about_kids: 1, about_others: 0, pay_answers: pay({ remit: 3000, paluwagan: 500 }) },
         income: null,
         goes: null
      });
      expect(b).toMatchObject({ payMonth: 17000, payFrom: 'said', sendsPhp: 3500, needsPhp: 3230, leftAfterNeeds: 10270 });
   });

   it('prefers the payslip to what they said', () => {
      const b = buildHouseholdBudget({ user: { ...alone, pay_answers: pay() }, income: income(9000), goes: null });
      expect(b).toMatchObject({ payMonth: 18000, payFrom: 'payslip' });
   });

   it('ignores a saved answer that is not one', () => {
      const b = buildHouseholdBudget({ user: { ...alone, pay_answers: { gross: 'lots' } }, income: null, goes: null });
      expect(b).toMatchObject({ pay: null, payMonth: null, payGap: null, sendsPhp: 0 });
   });

   it('money sent to family counts before someone alone is flagged', () => {
      const user = { ...alone, pay_answers: pay({ remit: 14000 }) };
      expect(buildHouseholdBudget({ user, income: income(9000), goes: goes(18500) })?.flag).toBeNull();
   });
});

describe('payGapOf (the hidden-loan question)', () => {
   const pay = (gross: number, net: number, loan_month = 0, advance = 0) =>
      ({
         gross,
         net,
         loans: loan_month ? ['sss'] : [],
         loan_month,
         months_left: loan_month ? 'lt4' : null,
         advance,
         paluwagan: 0,
         remit: 0
      }) as Parameters<typeof payGapOf>[0];

   it('says nothing when government deductions cover what is taken', () => {
      expect(payGapOf(pay(20000, 17500))).toBeNull();
      // By the rates ₱1,700 goes at ₱20,000: SSS 1,000, PhilHealth 500, Pag-IBIG 200, no tax.
      expect(payGapOf(pay(20000, 17301))).toBeNull(); // ₱999 over
      expect(payGapOf(pay(20000, 17300))).toMatchObject({ gapPhp: 1000 });
      expect(payGapOf(null)).toBeNull();
   });

   it('says nothing when the loans and advance they named cover the rest', () => {
      expect(payGapOf(pay(20000, 13000, 4000, 1000))).toBeNull();
   });

   it('asks when take-home is well below gross and nothing they named explains it', () => {
      const gap = payGapOf(pay(20000, 13000));
      expect(gap).toMatchObject({ takenPhp: 7000, namedPhp: 0, gapPhp: 5300 });
      expect(gap?.text).toContain('About ₱5,300 a month');
      expect(gap?.text).toContain('government deductions (about ₱1,700 by the official rates) do not explain');
      expect(gap?.text).toContain('Ask what it is');
   });

   it('counts only what is left after the loans they named', () => {
      const gap = payGapOf(pay(20000, 11000, 3000));
      expect(gap).toMatchObject({ takenPhp: 9000, namedPhp: 3000, gapPhp: 4300 });
      expect(gap?.text).toContain('₱3,000 in loans and advances they named');
   });

   it('does not ask about small change', () => {
      expect(payGapOf(pay(20000, 17400))).toBeNull(); // ₱900 over
      expect(payGapOf(pay(60000, 48000))).toBeNull(); // ₱2,032 over ₱9,968, under 5% of gross
   });

   it('counts GSIS instead of SSS for a government employee', () => {
      // ₱9,000 taken at ₱40,000: ₱5,568 by the rates with SSS, ₱7,048 with GSIS (₱1,952 left, under 5% of gross)
      expect(payGapOf(pay(40000, 31000))?.gapPhp).toBe(3432);
      expect(payGapOf(pay(40000, 31000), null, 0, { gsis: true })).toBeNull();
   });

   it('takes off what the payslips’ own lines explain, and says so', () => {
      expect(payGapOf(pay(20000, 13000), null, 4400)).toBeNull(); // ₱900 left
      const gap = payGapOf(pay(20000, 13000, 1000), null, 2000);
      expect(gap?.gapPhp).toBe(2300);
      expect(gap?.text).toContain(
         'government deductions (about ₱1,700 by the official rates), the ₱2,000 for attendance and company deductions on the payslips and the ₱1,000 in loans and advances they named do not explain'
      );
   });
});

describe('rent, bills and debts come off the net pay (Emma 2026-12-15)', () => {
   const checkin = (answers: Record<string, unknown>, signUp: Record<string, unknown> | null = null) => ({
      from: 'loan',
      answers,
      sign_up: signUp
   });
   const all = {
      rent: { mode: 'share', amount: 2500 },
      bills: { none: false, amount: 1200 },
      debts: { has: 'yes', who: ['app'], monthly: 1500, late: 'no' }
   };

   it('reads each part from the newest answer, else sign-up; never asked = null, never 0', () => {
      expect(homeCostsOf(checkin(all))).toEqual({ rentPhp: 2500, rentShared: true, billsPhp: 1200, debtsPhp: 1500 });
      expect(homeCostsOf(checkin({ rent: { mode: 'none', amount: null } }, { bills: { none: true, amount: null } }))).toEqual({
         rentPhp: 0,
         rentShared: false,
         billsPhp: 0,
         billsWithNet: true,
         debtsPhp: null
      });
      expect(homeCostsOf(null)).toEqual({ rentPhp: null, rentShared: false, billsPhp: null, debtsPhp: null });
      expect(homeCostsOf(checkin({ rent: { mode: 'pay', amount: 'lots' } })).rentPhp).toBeNull();
   });

   it('left after bills = net pay − rent − bills − debts − money sent; every part shown', () => {
      const pay = {
         gross: 20000,
         net: 15000,
         loans: ['sss'],
         loan_month: 1000,
         months_left: 'lt4',
         advance: 0,
         paluwagan: 500,
         remit: 1000
      };
      const b = buildHouseholdBudget({ user: { ...alone, pay_answers: pay, loan_checkin: checkin(all) }, income: null, goes: null });
      // The SSS loan is already off the net pay: not taken again.
      expect(b?.leftAfterBills).toBe(15000 - 2500 - 1200 - 1500 - 1500);
      expect(b?.leftAfterNeeds).toBe(15000 - 1900 - 1500 - 2500 - 1200 - 1500);
      expect(b?.notAsked).toBeNull();
      expect(costsTakenText(b!.costs)).toBe('₱2,500 rent (their share), ₱1,200 water and electricity, ₱1,500 debts');
   });

   it('rent or bills never asked: no "left after bills", said so; basics still take off what is known', () => {
      const b = buildHouseholdBudget({ user: { ...alone, loan_checkin: checkin({ debts: all.debts }) }, income: income(9000), goes: null });
      expect(b?.leftAfterBills).toBeNull();
      expect(b?.notAsked).toBe('rent and bills');
      expect(b?.leftAfterNeeds).toBe(18000 - 1900 - 1500);
      const none = buildHouseholdBudget({ user: alone, income: income(9000), goes: null });
      expect(none?.notAsked).toBe('rent, bills and debts');
      expect(none?.leftAfterNeeds).toBe(18000 - 1900);
   });

   it('the flag names what was taken off and what was never asked, and rent can stop it', () => {
      const flagged = buildHouseholdBudget({
         user: { ...alone, loan_checkin: checkin({ rent: { mode: 'pay', amount: 3000 } }) },
         income: income(9000),
         goes: goes(18500)
      });
      expect(flagged?.flag?.text).toContain(
         'After ₱3,000 rent and up to ₱3,000 for one person’s basics (our estimate), about ₱12,000 of the pay is not explained. Bills and debts not asked yet.'
      );
      expect(flagged?.flag?.sparePhp).toBe(18000 - 3000 - 3000);
      // Rent, bills and debts that use the money up: nothing left to ask about.
      const used = buildHouseholdBudget({
         user: {
            ...alone,
            loan_checkin: checkin({ rent: { mode: 'pay', amount: 9000 }, bills: { none: false, amount: 3000 }, debts: all.debts })
         },
         income: income(9000),
         goes: goes(18500)
      });
      expect(used?.flag).toBeNull();
   });
});

describe('a half-month payslip with 13th-month pay on it', () => {
   const withBonus = (normalNet: number): IncomePicture => {
      const pic = income(27000);
      return { ...pic, payslip: { ...pic.payslip!, oneTime: { php: 18000, normalNet } } };
   };

   it('counts twice without the 13th month', () => {
      expect(buildHouseholdBudget({ user: alone, income: withBonus(9000), goes: null })).toMatchObject({
         payMonth: 18000,
         payFrom: 'payslip'
      });
   });

   it('says nothing about a month when the 13th month is all there is on it', () => {
      expect(buildHouseholdBudget({ user: alone, income: withBonus(0), goes: null })?.payMonth ?? null).toBeNull();
   });
});

describe('their payslips added up to a month', () => {
   const typed = { gross: 25000, net: 13000, loans: [], loan_month: 0, months_left: null, advance: 0, paluwagan: 0, remit: 0 };
   const payslipMonth = { gross: 24000, net: 19000 };
   const user = { ...alone, pay_answers: typed };
   it('is the month when the newest payslip’s own days make none, before what they typed', () => {
      const b = buildHouseholdBudget({ user, income: income(9000, 17), goes: null, payslipMonth });
      expect([b?.payMonth, b?.payFrom]).toEqual([19000, 'payslip']);
      expect(buildHouseholdBudget({ user, income: income(9000, 15), goes: null, payslipMonth })?.payMonth).toBe(18000);
      expect(buildHouseholdBudget({ user, income: income(9000, 17), goes: null, payslipMonth: null })?.payMonth).toBe(13000);
   });
   describe('says how sure the pay is', () => {
      type Pic = NonNullable<IncomePicture['payslip']>;
      const send = (count: number, net: number, days: number | null = 15, others: number[] = []) => {
         const pic = income(9000, days);
         const payslips = others.map((periodDays) => ({ ...pic.payslip, periodDays }) as Pic);
         return { ...pic, payslips, payslip: { ...pic.payslip!, month: { net, count } } } as IncomePicture;
      };
      const of = (pic: IncomePicture | null, over: Partial<Parameters<typeof buildHouseholdBudget>[0]> = {}) => {
         const b = buildHouseholdBudget({ user: alone, income: pic, goes: null, ...over });
         return [b?.payMonth, b?.paySource, b?.payAbout];
      };
      it('two halves, one half, a month, a week', () => {
         expect(of(send(2, 19500))).toEqual([19500, 'from 2 payslips of one month', false]);
         expect(of(income(9000))).toEqual([18000, 'one half-month payslip, doubled', true]);
         expect(of(income(18000, 30))).toEqual([18000, 'one monthly payslip', false]);
         expect(of(income(3000, 7))).toEqual([13000, 'one weekly payslip, made into a month', true]);
         expect(of(income(9000, 17), { payslipMonth })).toEqual([19000, 'from their payslips of one month', false]);
      });
      it('only their word: with no payslip, or with one that gives no month', () => {
         expect(of(null, { user })).toEqual([13000, 'their own number, no payslip yet', false]);
         expect(of(income(9000, 17), { user })).toEqual([13000, 'their own number, no month from the payslip', false]);
      });
      it('a send averaged over more than a month is not used: three halves, or a half next to a monthly payslip', () => {
         expect(of(send(3, 19500))).toEqual([18000, 'one half-month payslip, doubled', true]);
         expect(of(send(2, 19500, 15, [15, 30]))).toEqual([18000, 'one half-month payslip, doubled', true]);
         expect(of(send(2, 19500, 30, [15, 30]))).toEqual([9000, 'one monthly payslip', false]);
      });
   });
   it('payslips added up in one send come before one payslip times two', () => {
      const two = income(9000, 15);
      const added = { ...two, payslip: two?.payslip && { ...two.payslip, month: { net: 19500, count: 2 } } } as typeof two;
      expect(buildHouseholdBudget({ user, income: added, goes: null, payslipMonth })?.payMonth).toBe(19500);
   });
   describe('two halves sent apart', () => {
      const half = (from: string, to: string, net: number, over: Record<string, unknown> = {}, currency = 'PHP'): PictureDoc => ({
         created_at: `${to}T03:00:00.000Z`,
         doc_type: 'payslip',
         verdict: 'looks_good',
         extracted: {
            currency,
            period_start: from,
            period_end: to,
            payslip: { employer: 'Sample Trading', gross_pay: net + 1000, net_pay: net, total_deductions: 1000, ...over }
         }
      });
      const older = half('2026-11-01', '2026-11-15', 11850);
      const month = (docs: PictureDoc[], over: Partial<Parameters<typeof buildHouseholdBudget>[0]> = {}) =>
         buildHouseholdBudget({ user: alone, income: buildIncomePicture({ docs, scans: [] }), goes: null, ...over });

      it('are the real month, before one half times two and before the month the check added up', () => {
         const newer = half('2026-11-16', '2026-11-30', 10300);
         expect(month([newer])?.payMonth).toBe(20600);
         expect(month([newer, older])).toMatchObject({ payMonth: 22150, payFrom: 'payslip' });
         expect(month([newer, older], { payslipMonth })?.payMonth).toBe(22150);
      });
      it('three halves: the newest two, never an average', () => {
         const docs = [half('2026-11-16', '2026-11-30', 10300), older, half('2026-10-16', '2026-10-31', 4000)];
         expect(month(docs)).toMatchObject({ payMonth: 22150, paySource: 'from 2 payslips of one month', payAbout: false });
      });
      it('the same period twice is one half, also when one copy was read differently', () => {
         for (const net of [11850, 11300])
            expect(month([older, half('2026-11-01', '2026-11-15', net)])).toMatchObject({
               payMonth: 23700,
               paySource: 'one half-month payslip, doubled',
               payAbout: true
            });
      });
      it('halves with a payday missing between them are not one month', () => {
         expect(month([half('2026-11-16', '2026-11-30', 10300), half('2026-10-16', '2026-10-31', 11850)])).toMatchObject({
            payMonth: 20600,
            payAbout: true
         });
      });
      it('a monthly or a weekly payslip next to a half is never the other half', () => {
         for (const other of [half('2026-10-16', '2026-11-15', 20000), half('2026-11-09', '2026-11-15', 5000)])
            expect(month([half('2026-11-16', '2026-11-30', 10300), other])?.paySource).not.toContain('2 payslips');
      });
      it('loans and an advance they typed are not taken off the payslip’s net pay again', () => {
         const loans = { loans: ['sss'], loan_month: 1500, months_left: 'lt4', advance: 1000 };
         const docs = [half('2026-11-16', '2026-11-30', 10300), older];
         const costs = { answers: { rent: { mode: 'none' }, bills: { none: true }, debts: { has: 'no' } } };
         const b = month(docs, { user: { ...alone, pay_answers: { ...typed, ...loans }, loan_checkin: costs } });
         expect(b).toMatchObject({ payMonth: 22150, leftAfterBills: 22150, leftAfterNeeds: 20250, leftAfterNeedsLow: 19150 });
      });
      it('leave out the 13th month on one of them', () => {
         const extra = { gross_pay: 23300, net_pay: 22300, one_time_pay: [{ label: '13th Month Pay', amount: 12000 }] };
         const pic = buildIncomePicture({ docs: [half('2026-11-16', '2026-11-30', 10300, extra), older], scans: [] });
         expect(pic?.payslipsMonth).toMatchObject({ net: 34150, oneTime: { php: 12000, normalNet: 22150 } });
         expect(buildHouseholdBudget({ user: alone, income: pic, goes: null })?.payMonth).toBe(22150);
      });
      it('a payslip for the 13th month alone is no half', () => {
         const only = half('2026-12-01', '2026-12-15', 12000, {
            gross_pay: 12000,
            total_deductions: 0,
            one_time_pay: [{ label: '13th Month Pay', amount: 12000 }]
         });
         const pic = buildIncomePicture({ docs: [only, half('2026-11-16', '2026-11-30', 10300), older], scans: [] });
         expect(pic?.payslips).toHaveLength(3);
         expect(pic?.payslipsMonth).toMatchObject({ net: 22150, to: '2026-11-30' });
      });
      it('four weekly payslips are brought up to a month, as one weekly payslip is', () => {
         const weeks = [
            half('2026-11-22', '2026-11-28', 3000),
            half('2026-11-15', '2026-11-21', 3000),
            half('2026-11-08', '2026-11-14', 3000),
            half('2026-11-01', '2026-11-07', 3000)
         ];
         expect(buildIncomePicture({ docs: weeks, scans: [] })?.payslipsMonth).toMatchObject({ count: 4, net: 12000 });
         expect(month(weeks)?.payMonth).toBe(13000);
         expect(month(weeks.slice(0, 1))?.payMonth).toBe(13000);
      });
      it('say nothing about a month in pesos when they are in another currency', () => {
         const docs = [half('2026-11-16', '2026-11-30', 10300, {}, 'IDR'), half('2026-11-01', '2026-11-15', 11850, {}, 'IDR')];
         expect(buildIncomePicture({ docs, scans: [] })?.payslipsMonth?.net).toBe(22150);
         expect(month(docs)?.payMonth).toBeNull();
      });
   });
   it('decides the missing-money question too, and says which numbers it used', () => {
      expect(payGapOf(typed)?.text).toContain('(₱25,000 pay, ₱13,000 received)');
      expect(payGapOf(typed, { gross: 24000, net: 21000 })).toBeNull();
      expect(payGapOf(typed, { gross: 24000, net: 15000 })?.text).toContain('(₱24,000 pay, ₱15,000 received on the payslips)');
   });
   it('asks on the payslips the pay box shows: never about a loan that stands on them', () => {
      const part = (key: BarPart['key'], php: number, lines: BarPart['lines'] = []): BarPart => ({
         key,
         label: key,
         php,
         share: php / 24000,
         lines
      });
      const month = (unexplained: number, over: Partial<PayslipsTotal> = {}): PayslipsTotal => ({
         count: 2,
         days: 30,
         gross: 24000,
         net: 15000,
         taken: 0.375,
         bar: [
            part('government', 2000),
            part('loans', 5500 - unexplained, [{ label: 'SSS LOAN', php: 5500 - unexplained }]),
            part('attendance', 1500),
            part('unexplained', unexplained, [{ label: 'SC-023', php: unexplained }]),
            part('left', 15000)
         ],
         detail: 'lines',
         from: '2026-11-01',
         to: '2026-11-30',
         ...over
      });
      const gap = (payslipsMonth: PayslipsTotal, over: object = {}, currency = 'PHP') =>
         buildHouseholdBudget({
            user: { ...user, pay_answers: { ...user.pay_answers, ...over } },
            income: { ...income(9000, 15, currency), payslipsMonth },
            goes: null
         })?.payGap ?? null;
      // They typed ₱25,000 and ₱13,000 and named no loan. On that alone we would ask about ₱9,611; the payslips show the loan.
      expect(payGapOf(typed)?.gapPhp).toBe(9611);
      expect(gap(month(0))).toBeNull();
      // A line with no name we know is asked about, by its print, and only that much.
      expect(gap(month(1600))).toMatchObject({ gapPhp: 1600 });
      expect(gap(month(1600))?.text).toContain('on the payslip and we do not know for what (SC-023)');
      // They named a loan no line names: that is the one.
      expect(gap(month(5500), { loans: ['company'], loan_month: 5000, months_left: 'lt4' })).toBeNull();
      // The payslips give only a total: the rates and the loans they named, on the payslips' own numbers.
      expect(gap(month(0, { detail: 'total', bar: [part('unexplained', 9000), part('left', 15000)] }))).toMatchObject({
         takenPhp: 9000,
         gapPhp: 6825
      });
      // Another currency: the rates say nothing about it.
      expect(gap(month(1600), {}, 'IDR')).toBeNull();
   });
   it('is one month whatever the payslips cover, and nothing when they are old or cover less', () => {
      const now = Date.parse('2026-12-16T00:00:00Z');
      const of = (over: Record<string, unknown>, at = '2026-12-01T00:00:00Z') =>
         monthOfPayslips({ status: 'full', gross: 24000, net: 19000, months: 1, ...over }, at, now);
      expect(of({})).toEqual(payslipMonth);
      // Two 14-day payslips count as a month; a payslip for two months is halved.
      expect(of({ months: 0.92 })).toEqual(payslipMonth);
      expect(of({ months: 2 })).toEqual({ gross: 12000, net: 9500 });
      for (const no of [of({ status: 'part' }), of({ net: null }), of({}, '2026-07-01T00:00:00Z'), monthOfPayslips(null, null, now)])
         expect(no).toBeNull();
   });
});
