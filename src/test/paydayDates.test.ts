// Due dates on payday + 1 (George, 2026-12-13). Mirrors app_private.payday_due_at (20261228043000_one_month_max);
// supabase/tests/payday_plus_one.test.sql checks the SQL side with the same cases.
import { describe, expect, it } from 'vitest';

import { PICK_MAX_DAYS, PICK_MIN_DAYS } from '@/lib/loanPricing';
import {
   buildPaydaySplit,
   cleanPaydays,
   paydayBefore,
   paydayDueDay,
   paydayDueDaysBetween,
   lastPickDay,
   paydayDueOptions,
   paydayDueSuggestion,
   paydayLabel,
   paydayWindowFromDays,
   readPaydayWindow,
   splitFirstDueDay,
   splitFitsPaydays
} from '@/lib/paydayDates';
import { buildTwoPartSchedule, canSplitRepayment, daysBetween } from '@/lib/repaymentSchedule';
import { emptyBorrowerContext, mapBorrowerContextForSave } from '@/lib/borrowerContextSave';

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const lastOfMonth = (day: string) => {
   const d = new Date(`${day}T00:00:00Z`);
   return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
};

describe('the case that started it: paid on the 20th, asked on Dec 13', () => {
   it('one payment: due Dec 21, the day after the Dec 20 payday (was Jan 21, 39 days out, until 2026-12-28)', () => {
      expect(paydayDueDay([20], '2026-12-13')).toBe('2026-12-21');
   });

   it('2 parts: Dec 21 and Jan 21, as George set by hand', () => {
      expect(buildPaydaySplit(115, '2026-12-13', '2027-01-21', [20])).toEqual([
         { due: '2026-12-21', amount: 57.5 },
         { due: '2027-01-21', amount: 57.5 }
      ]);
   });

   it('her saved 1st-5th range is no longer a payday: no exact day = no payday date', () => {
      expect(paydayDueDay([], '2026-12-13')).toBeNull();
   });
});

describe('paydayDueDay: the latest payday + 1 that is 7..31 days out', () => {
   it('monthly paydays', () => {
      expect(paydayDueDay([20], '2026-12-01')).toBe('2026-12-21'); // Jan 21 is 51 days out
      expect(paydayDueDay([5], '2026-12-13')).toBe('2027-01-06');
      expect(paydayDueDay([20], '2026-12-13')).toBe('2026-12-21'); // Jan 21 is 39 days out
   });

   it('paid once a month, the next payday + 1 under a week away: the one after it, past 31 days', () => {
      expect(paydayDueDay([18], '2026-12-13')).toBe('2027-01-19'); // Dec 19 is only 6 days out, Jan 19 is 37
      expect(lastPickDay([18], '2026-12-13')).toBe('2027-01-19');
      expect(paydayDueDay([18], '2026-12-12')).toBe('2026-12-19'); // a day earlier: 7 days out, it fits
      expect(lastPickDay([18], '2026-12-12')).toBe('2027-01-12');
   });

   it('the last day to pick is 31 days out for everyone else, with or without a payday on file', () => {
      expect(lastPickDay([], '2026-12-28')).toBe('2027-01-28');
      expect(lastPickDay([5, 20], '2026-12-28')).toBe('2027-01-28');
   });

   it('twice a month: the later one', () => {
      expect(paydayDueDay([15, 31], '2026-12-13')).toBe('2027-01-01'); // Jan 16 is 34 days out
      expect(paydayDueDay([15, 30], '2026-12-20')).toBe('2027-01-16'); // Jan 31 is 42 days out
      expect(paydayDueDay([15, 30], '2026-12-31')).toBe('2027-01-31'); // 31 days out
      expect(paydayDueDay([5, 20], '2026-12-28')).toBe('2027-01-21'); // was Feb 6, 40 days out (George, 2026-12-28)
   });

   it('31 = the last day of the month, also in February; a 30 in February is Feb 28', () => {
      expect(paydayDueDay([31], '2027-01-29')).toBe('2027-03-01'); // Feb 28 payday, 31 days out
      expect(paydayDueDay([30], '2027-01-29')).toBe('2027-03-01');
      expect(paydayDueDay([31], '2026-12-13')).toBe('2027-01-01');
      expect(paydayDueDay([29], '2028-01-25')).toBe('2028-03-01'); // leap year: Feb 29, nothing fits in 31 days
   });

   it('nothing to go on = null (the form keeps 30 days)', () => {
      expect(paydayDueDay([], '2026-12-13')).toBeNull();
      expect(paydayDueDay([20], 'junk')).toBeNull();
   });

   it('a full year, every payday 1..31: always 7..31 days out (37 when none fits), always the day after a payday, never a later one in range', () => {
      for (let i = 0; i < 366; i++) {
         const today = addDays('2026-12-13', i);
         for (let p = 1; p <= 31; p++) {
            const due = paydayDueDay([p], today);
            expect(due, `${p} @ ${today}`).not.toBeNull();
            const days = daysBetween(today, due!);
            expect(days).toBeGreaterThanOrEqual(PICK_MIN_DAYS);
            // Past 31 days only when no payday + 1 is 7..31 days out, and then the first one after.
            const fits = paydayDueDaysBetween([p], addDays(today, PICK_MIN_DAYS), addDays(today, PICK_MAX_DAYS));
            if (fits.length) expect(days, `${p} @ ${today}`).toBeLessThanOrEqual(PICK_MAX_DAYS);
            else {
               expect(days, `${p} @ ${today}`).toBeLessThanOrEqual(37);
               expect(paydayDueDaysBetween([p], addDays(today, PICK_MAX_DAYS + 1), addDays(due!, -1))).toEqual([]);
            }
            expect(lastPickDay([p], today)).toBe(fits.length ? addDays(today, PICK_MAX_DAYS) : due);
            const payday = paydayBefore(due!);
            const dayOfMonth = Number(payday.slice(8, 10));
            expect(dayOfMonth === p || (dayOfMonth < p && payday === lastOfMonth(payday)), `${p} @ ${today} -> ${due}`).toBe(true);
            // No later payday + 1 inside the 31 days.
            expect(paydayDueDaysBetween([p], addDays(due!, 1), addDays(today, PICK_MAX_DAYS))).toEqual([]);
         }
      }
   });
});

describe('2 parts', () => {
   it('the first part goes on the payday + 1 nearest halfway', () => {
      expect(splitFirstDueDay([15, 31], '2026-12-13', '2027-01-16')).toBe('2027-01-01');
   });

   it('no payday in between (paid monthly, payday soon): halfway, as before', () => {
      expect(splitFirstDueDay([18], '2026-12-13', '2027-01-19')).toBe(buildTwoPartSchedule(100, '2026-12-13', '2027-01-19')[0].due);
      expect(splitFirstDueDay([18], '2026-12-13', '2027-01-19')).toBe('2027-01-01');
      expect(splitFirstDueDay([], '2026-12-13', '2027-01-13')).toBe('2026-12-29');
   });

   it('a full year of paydays and requests: every schedule passes the 2-part rule', () => {
      const pairs: number[][] = [];
      for (let p = 1; p <= 31; p++) pairs.push([p]);
      for (const pair of [[15, 31], [15, 30], [10, 25], [5, 20], [1, 15]]) pairs.push(pair);
      for (let i = 0; i < 366; i += 3) {
         const today = addDays('2026-12-13', i);
         for (const days of pairs) {
            const due = paydayDueDay(days, today)!;
            if (!canSplitRepayment(100, today, due) || !splitFitsPaydays(days, today, due)) continue;
            const total = 107.5;
            const [a, b] = buildPaydaySplit(total, today, due, days);
            // Both parts the day after a payday.
            expect(paydayDueDaysBetween(days, a.due, a.due)).toEqual([a.due]);
            // private.enforce_loan_repayment_schedule: 2 equal parts, in order, adding up, last on the due date, 28+ days.
            expect(Math.abs(a.amount - b.amount)).toBeLessThanOrEqual(0.011);
            expect(Math.round((a.amount + b.amount) * 100)).toBe(total * 100);
            expect(a.due < b.due).toBe(true);
            expect(b.due).toBe(due);
            expect(daysBetween(today, b.due)).toBeGreaterThanOrEqual(27);
            expect(daysBetween(today, a.due)).toBeGreaterThanOrEqual(7);
         }
      }
   });
});

describe('any day can be picked; a day off their payday gets one suggestion (George, 2026-12-13)', () => {
   it('the days marked in the calendar: every payday + 1 in reach', () => {
      expect(paydayDueOptions([20], '2026-12-13')).toEqual(['2026-12-21']);
      expect(paydayDueOptions([18], '2026-12-13')).toEqual(['2027-01-19']);
      expect(paydayDueOptions([15, 30], '2026-12-18')).toEqual(['2026-12-31', '2027-01-16']);
      expect(paydayDueOptions([], '2026-12-13')).toEqual([]);
   });

   it('paid on the 15th and 30th, picks Jan 10: use Jan 16 (the next day after a payday)', () => {
      expect(paydayDueSuggestion([15, 30], '2026-12-18', '2027-01-10')).toBe('2027-01-16');
      expect(paydayDueSuggestion([15, 30], '2026-12-18', '2026-12-28')).toBe('2026-12-31');
   });

   it('2 days after a payday is fine too (George, 2026-12-28); 3 days after is not', () => {
      expect(paydayDueSuggestion([15, 30], '2026-12-18', '2027-01-01')).toBeNull();
      expect(paydayDueSuggestion([15, 30], '2026-12-18', '2027-01-02')).toBe('2027-01-16');
   });

   it('after the last payday + 1 in reach: the last one; on a payday + 1 or no payday: nothing', () => {
      expect(paydayDueSuggestion([15, 30], '2026-12-18', '2027-01-18')).toBe('2027-01-16');
      expect(paydayDueSuggestion([18], '2026-12-13', '2027-01-19')).toBeNull();
      expect(paydayDueSuggestion([20], '2026-12-13', '2026-12-21')).toBeNull();
      expect(paydayDueSuggestion([], '2026-12-13', '2027-01-10')).toBeNull();
   });
});

describe('2 parts only when both parts land after a payday', () => {
   it('paid on the 20th, asked Dec 13: Dec 21 + Jan 21', () => {
      expect(splitFitsPaydays([20], '2026-12-13', '2027-01-21')).toBe(true);
      expect(buildPaydaySplit(110, '2026-12-13', '2027-01-21', [20]).map((p) => p.due)).toEqual(['2026-12-21', '2027-01-21']);
   });

   it('asked Dec 16: Dec 21 is under a week away, so no 2 parts (was: first part Jan 3, before payday)', () => {
      expect(splitFitsPaydays([20], '2026-12-16', '2027-01-21')).toBe(false);
   });

   it('no payday on file ("it changes"): 2 parts as before, halfway', () => {
      expect(splitFitsPaydays([], '2026-12-16', '2027-01-21')).toBe(true);
      expect(splitFitsPaydays(null, '2026-12-16', '2027-01-21')).toBe(true);
   });
});

describe('helpers', () => {
   it('cleanPaydays keeps 1 or 2 real days in order', () => {
      expect(cleanPaydays([31, 15])).toEqual([15, 31]);
      expect(cleanPaydays(['20'])).toEqual([20]);
      expect(cleanPaydays([0, 32, 1.5, null, 20, 20])).toEqual([20]);
      expect(cleanPaydays('20')).toEqual([]);
   });

   it('paydayDueDaysBetween lists each payday + 1', () => {
      expect(paydayDueDaysBetween([15, 31], '2026-12-13', '2027-01-31')).toEqual(['2026-12-16', '2027-01-01', '2027-01-16']);
   });

   it('labels', () => {
      expect(paydayLabel([20])).toBe('20th');
      expect(paydayLabel([15, 31])).toBe('15th & 30th');
      expect(paydayLabel([10, 31])).toBe('10th & last day');
      expect(paydayLabel([31])).toBe('Last day');
      expect(paydayLabel([1, 22])).toBe('1st & 22nd');
      expect(paydayLabel([11, 13])).toBe('11th & 13th');
   });
});

describe('the bio form keeps the exact day', () => {
   it('paydayWindowFromDays / readPaydayWindow', () => {
      expect(paydayWindowFromDays([20])).toBe('days:20');
      expect(paydayWindowFromDays([31, 15])).toBe('days:15,31');
      expect(paydayWindowFromDays([])).toBe('varies');
      expect(readPaydayWindow('days:15,31')).toEqual({ paydays: [15, 31], noFixed: false, exact: true });
      expect(readPaydayWindow('varies')).toEqual({ paydays: [], noFixed: true, exact: true });
      // Old ranges from drafts and profiles are not exact: the picker asks the day.
      expect(readPaydayWindow('15_20')).toEqual({ paydays: [], noFixed: false, exact: false });
      expect(readPaydayWindow('')).toMatchObject({ exact: false });
      expect(readPaydayWindow('days:junk')).toMatchObject({ exact: false });
   });

   it('the save writes the exact day(s) and still fills the old columns the bot and team views read', () => {
      const base = { ...emptyBorrowerContext, incomeSetup: 'full_time', cashGaps: ['transport'] };
      expect(mapBorrowerContextForSave({ ...base, paydayWindow: 'days:20' })).toMatchObject({
         paydayDays: [20],
         paydayType: 'mid-month',
         paydayStart: 20,
         paydayEnd: 20
      });
      expect(mapBorrowerContextForSave({ ...base, paydayWindow: 'days:31' })).toMatchObject({ paydayDays: [31], paydayType: 'end-of-month' });
      expect(mapBorrowerContextForSave({ ...base, paydayWindow: 'days:15,31' })).toMatchObject({ paydayDays: [15, 31], paydayStart: 15, paydayEnd: 31 });
      expect(mapBorrowerContextForSave({ ...base, paydayWindow: 'varies' })).toMatchObject({ paydayDays: [], paydayType: 'irregular' });
      // An old range still saves as before, and leaves users.payday_days alone.
      const old = mapBorrowerContextForSave({ ...base, paydayWindow: '15_20' });
      expect(old).toMatchObject({ paydayType: 'mid-month', paydayStart: 15, paydayEnd: 20 });
      expect(old).not.toHaveProperty('paydayDays');
   });
});
