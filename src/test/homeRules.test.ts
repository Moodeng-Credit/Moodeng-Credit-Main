import { describe, expect, it } from 'vitest';

import type { LimitGrowth, LimitGrowthOpenLoan } from '@/lib/limitGrowth';
import { previewMonthGrowth, previewRepayGrowth } from '@/lib/limitGrowthPreview';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import {
   canAddWithThisRepay,
   dayRange,
   dayWords,
   dueDay,
   getLimitLine,
   moneyGoesFirst,
   nextMilestone,
   orderDues,
   proofEndsOn,
   showsConnectWallet
} from '@/views/dashboard-v2/homeRules';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';

// What the borrower home may say about the limit, and in which order it shows things. Made-up loans.

const LOAN = 'loan-1';
const due = (over: Partial<DashboardV2Due> = {}): DashboardV2Due => ({
   id: LOAN,
   amount: 16.5,
   daysRemaining: 6,
   // Midnight in Manila after Dec 27: the last day to pay is Dec 27.
   deadline: '2026-12-27T16:00:00.000Z',
   zone: 'Asia/Manila',
   lenderName: 'a moo-lender',
   isOverdue: false,
   ...over
});
const growth = (open: Partial<LimitGrowthOpenLoan> = {}, over: Partial<LimitGrowth> = {}): LimitGrowth => {
   const base = previewRepayGrowth('early', LOAN)!;
   return {
      ...base,
      ...over,
      openLoan: { ...base.openLoan!, fullFrom: '2026-12-23T16:00:00.000Z', zone: 'Asia/Manila', ...open }
   };
};

describe('canAddWithThisRepay: only the server’s own yes about this very loan', () => {
   const NOTHING = { earlyAmount: 0, fullAmount: 0, graceAmount: 0, earlySpin: false };
   it.each<[string, LimitGrowth | null, string | null, boolean, boolean]>([
      ['early, more on the better days', growth({ ...NOTHING, fullAmount: 2 }), LOAN, false, true],
      ['early, only the small raise for paying on time', growth({ ...NOTHING, earlyAmount: 1 }), LOAN, false, true],
      ['early, only a spin', growth({ ...NOTHING, earlySpin: true }), LOAN, false, true],
      ['inside the better days', growth({ ...NOTHING, phase: 'full', fullAmount: 2 }), LOAN, false, true],
      [
         'inside the better days, but they add nothing',
         growth({ ...NOTHING, phase: 'full', earlyAmount: 1, earlySpin: true }),
         LOAN,
         false,
         false
      ],
      ['nothing to add', growth(NOTHING), LOAN, false, false],
      ['month used up', previewMonthGrowth('3', LOAN), LOAN, false, false],
      ['at their top', previewRepayGrowth('top', LOAN), LOAN, false, false],
      ['a loan smaller than the limit', previewRepayGrowth('notfull', LOAN), LOAN, false, false],
      ['the days after the due day', growth({ phase: 'grace' }), LOAN, false, false],
      ['late by the server', growth({ phase: 'late' }), LOAN, false, false],
      ['phase unknown', growth({ phase: null }), LOAN, false, false],
      ['amounts unknown', growth({ earlyAmount: null, fullAmount: null, earlySpin: null }), LOAN, false, false],
      ['another loan is late', growth(), LOAN, true, false],
      ['the answer is about another loan', growth({ loanId: 'loan-2' }), LOAN, false, false],
      ['the answer names no loan', growth({ loanId: null }), LOAN, false, false],
      ['held back by pace (they can borrow less than their limit)', growth({}, { limit: 20, usableLimit: 15 }), LOAN, false, false],
      ['the rule is off', growth({}, { on: false }), LOAN, false, false],
      ['no answer', null, LOAN, false, false],
      ['no loan out', previewMonthGrowth('1'), null, false, false]
   ])('%s', (_name, answer, mainDueId, anyOverdue, expected) => {
      expect(canAddWithThisRepay(answer, mainDueId, anyOverdue)).toBe(expected);
   });
});

describe('the quiet limit line', () => {
   const { limitLine } = homeCopy('en');
   const line = (answer: LimitGrowth | null, dues = [due()]) => getLimitLine(answer, dues, limitLine);
   it('before the better days: the days, up to the same day "Pay by" shows', () => {
      expect(line(growth())).toBe('Pay Dec 24–27 and your limit will probably be higher.');
      expect(dueDay(due())).toBe('Dec 27');
   });
   it('across two months, and on one day', () => {
      expect(line(growth(), [due({ deadline: '2027-01-02T16:00:00.000Z' })])).toBe(
         'Pay Dec 24–Jan 2 and your limit will probably be higher.'
      );
      expect(dayRange('Dec 27', 'Dec 27')).toBe('Dec 27');
   });
   it('Indonesian, Thai and Vietnamese: the days in their own words; English and Filipino as before', () => {
      const other = (locale: string, dues = [due()]) => getLimitLine(growth(), dues, { ...limitLine, window: (days) => days }, locale);
      const nextYear = [due({ deadline: '2027-01-02T16:00:00.000Z' })];
      expect(['en', 'fil', 'id', 'th', 'vi'].map((l) => other(l))).toEqual([
         'Dec 24–27',
         'Dec 24–27',
         '24–27 Des',
         '24–27 ธ.ค.',
         '24–27 thg 12'
      ]);
      expect(['id', 'th', 'vi'].map((l) => other(l, nextYear))).toEqual(['24 Des–2 Jan', '24 ธ.ค.–2 ม.ค.', '24 thg 12–2 thg 1']);
      expect(['en', 'fil', 'id', 'th', 'vi'].map((l) => dayWords('Dec 27', l))).toEqual([
         'Dec 27',
         'Dec 27',
         '27 Des',
         '27 ธ.ค.',
         '27 thg 12'
      ]);
   });
   it('a loan paid in two parts: no days, only "on time"', () => {
      // Two payments: the loan ends later than this payment, so no days are named (never a day after "Pay by").
      expect(line(growth(), [due({ finalDeadline: '2026-12-30T16:00:00.000Z' })])).toBe(limitLine.onTime);
   });
   it('inside them: pay now', () => {
      expect(line(growth({ phase: 'full' }))).toBe('Pay now and your limit will probably be higher.');
   });
   it('no better days to name (or their start is unreadable): pay on time', () => {
      expect(line(growth({ fullAmount: 0, earlyAmount: 1 }))).toBe('Pay on time and your limit will probably be higher.');
      expect(line(growth({ fullFrom: 'nope' }))).toBe('Pay on time and your limit will probably be higher.');
      expect(line(growth({ fullFrom: '2026-12-29T16:00:00.000Z' }))).toBe('Pay on time and your limit will probably be higher.');
   });
   it('nothing at all when it can’t grow, is late or is not known', () => {
      expect(line(null)).toBeNull();
      expect(line(previewMonthGrowth('3', LOAN))).toBeNull();
      expect(line(growth(), [])).toBeNull();
      expect(line(growth(), [due(), due({ id: 'late', isOverdue: true, daysRemaining: -2 })])).toBeNull();
   });
   it('no language’s line holds a dollar amount', () => {
      for (const locale of ['en', 'fil', 'id', 'th', 'vi'] as const) {
         const words = homeCopy(locale).limitLine;
         expect(`${words.now} ${words.onTime} ${words.window('Dec 24–27')}`).not.toMatch(/[$₱+]/);
      }
   });
});

describe('the line and "Pay by" never name two different last days', () => {
   it.each(['Asia/Manila', 'Asia/Bangkok', 'Asia/Dubai', 'America/New_York', undefined])('zone %s', (zone) => {
      // One hour after midnight in Manila: read in the growth answer's zone instead of the loan's, it is a day later.
      const main = due({ zone, deadline: '2026-12-27T17:00:00.000Z' });
      const line = getLimitLine(growth(), [main], homeCopy('en').limitLine) ?? '';
      const end = dueDay(main)?.split(' ')[1];
      expect(line).toMatch(new RegExp(`–(?:[A-Z][a-z]{2} )?${end} `));
   });
});

describe('the order of things', () => {
   it('the late loan first, then the soonest', () => {
      const dues = [
         due({ id: 'b', daysRemaining: 9 }),
         due({ id: 'a', daysRemaining: 2 }),
         due({ id: 'late', daysRemaining: -1, isOverdue: true })
      ];
      expect(orderDues(dues).map((item) => item.id)).toEqual(['late', 'a', 'b']);
      expect(dues[0].id).toBe('b');
   });
   it('money waiting for them goes first until paying is 3 days away', () => {
      expect(moneyGoesFirst([])).toBe(true);
      expect(moneyGoesFirst([due({ daysRemaining: 4 })])).toBe(true);
      expect(moneyGoesFirst([due({ daysRemaining: 3 })])).toBe(false);
      expect(moneyGoesFirst([due({ daysRemaining: 20 }), due({ id: 'late', daysRemaining: -1, isOverdue: true })])).toBe(false);
   });
   it('income proof: named within 3 weeks of its last day, not before', () => {
      const now = Date.parse('2026-12-22T04:00:00Z');
      expect(proofEndsOn('2027-01-10', now)).toBe('Jan 10');
      expect(proofEndsOn('2027-02-10', now)).toBeNull();
      expect(proofEndsOn(null, now)).toBeNull();
      expect(proofEndsOn('soon', now)).toBeNull();
   });
   it('closed with a loan still out: "Repay a loan on time" stays, the others do not', () => {
      const [first] = SAMPLE_STATES.verified.allMilestones;
      const open = ['first-loan-request', 'first-on-time-repayment'].map((id) => ({
         ...first,
         id,
         status: 'locked' as const,
         isVoucher: false
      }));
      const out = { allMilestones: open, dues: [due({})] };
      expect(nextMilestone(out, false, true)?.id).toBe('first-on-time-repayment');
      expect(nextMilestone(out, false)?.id).toBe('first-loan-request');
      expect(nextMilestone({ ...out, dues: [] }, false, true)).toBeNull();
      expect(nextMilestone({ ...out, allMilestones: open.slice(0, 1) }, false, true)).toBeNull();
   });
   it('"Connect Wallet, Receive USDC loans": not for someone we can’t lend to, unless a loan is out', () => {
      const shows = (showConnectWallet: boolean, dues: ReturnType<typeof due>[], closed: boolean) =>
         showsConnectWallet({ showConnectWallet, dues }, closed);
      expect(shows(true, [], false)).toBe(true);
      expect(shows(true, [], true)).toBe(false);
      expect(shows(true, [due({})], true)).toBe(true);
      expect(shows(false, [due({})], true)).toBe(false);
   });
   it('one milestone: the first one still open, or the reward that is ready', () => {
      const model = SAMPLE_STATES.verified;
      expect(nextMilestone(model, false)?.status).not.toBe('unlocked');
      expect(nextMilestone(model, true)?.isVoucher).toBe(true);
      expect(nextMilestone({ allMilestones: [], dues: [] }, true)).toBeNull();
      // We can't lend to them: no "Post your first loan request", but a reward that is ready stays theirs.
      expect(nextMilestone({ ...model, dues: [] }, false, true)).toBeNull();
      expect(nextMilestone({ ...model, dues: [] }, true, true)?.isVoucher).toBe(true);
   });
});
