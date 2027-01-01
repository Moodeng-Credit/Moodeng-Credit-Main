import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parsePaydayDue } from '@/hooks/usePaydayDue';

describe('payday due (public.my_payday_due, 20261213190000_payday_plus_one)', () => {
   it('switch on: their payday(s), whether they told us the exact day, and the server due day when it is in reach', () => {
      expect(parsePaydayDue({ on: true, due: '2027-01-21', days: 24, paydays: [20], exact: true })).toEqual({
         paydays: [20],
         exact: true,
         due: '2027-01-21',
         days: 24,
         noDays: []
      });
      expect(parsePaydayDue({ on: true, due: null, days: null, paydays: [], exact: false })).toEqual({ paydays: [], exact: false, due: null, days: null, noDays: [] });
      // "My pay day changes": asked, no day.
      expect(parsePaydayDue({ on: true, due: null, days: null, paydays: [], exact: true })).toMatchObject({ paydays: [], exact: true });
      // The pre-screening's "15th and 30th": answered, not asked again.
      expect(parsePaydayDue({ on: true, due: '2027-01-16', days: 30, paydays: [15, 31], exact: true })).toMatchObject({ paydays: [15, 31], exact: true });
      // Only an old range on file: not answered, the request asks first.
      expect(parsePaydayDue({ on: true, due: null, days: null, paydays: [], exact: false })).toMatchObject({ paydays: [], exact: false });
   });

   it('junk is dropped, never an error', () => {
      expect(parsePaydayDue({ on: true, due: '2027-01-02', days: 60, paydays: [40, 'x'], no_days: 'junk' })).toEqual({ paydays: [], exact: false, due: null, days: null, noDays: [] });
      expect(parsePaydayDue({ on: true, due: 'Jan 2', days: 32 })).toMatchObject({ due: null });
   });

   it('the days nobody repays on (app_private.no_due_days), and a due day that moved a few days past 37', () => {
      expect(
         parsePaydayDue({
            on: true,
            due: '2027-03-29',
            days: 41,
            paydays: [24],
            exact: true,
            no_days: [{ day: '2027-03-25', why: 'holiday', name: 'Maundy Thursday' }, { day: '2027-03-29', why: 'birthday' }, { day: 'soon' }, null]
         })
      ).toMatchObject({ due: '2027-03-29', noDays: [{ day: '2027-03-25', why: 'holiday', name: 'Maundy Thursday' }, { day: '2027-03-29', why: 'birthday' }] });
   });

   it('switch off or nothing = null (the form asks nothing, 30 days)', () => {
      expect(parsePaydayDue({ on: false })).toBeNull();
      expect(parsePaydayDue(null)).toBeNull();
   });
});

describe('the automatic send waits for their payday', () => {
   it('the form holds autoSubmit until the payday read settles, and RequestBoard reads the payday from a ref', () => {
      const modal = readFileSync('src/views/dashboard/components/LoanRequestModal.tsx', 'utf8');
      expect(modal).toContain('const paydayPending = paydayRead === undefined;');
      expect(modal).toContain('if (paydayPending) return;');
      const board = readFileSync('src/views/dashboard/RequestBoard.tsx', 'utf8');
      expect(board).toContain('buildPaydaySplit(parsedRepaymentAmount, today, days.slice(0, 10), paydaysRef.current, noDaysRef.current)');
      // The send never builds 2 parts the form would not offer.
      expect(board).toContain('splitFitsPaydays(paydaysRef.current, today, days.slice(0, 10), noDaysRef.current)');
      expect(modal).toContain('splitFitsPaydays(paydays, today, selectedDate, noDays)');
      expect(readFileSync('src/views/dashboard/components/EditLoanRequestModal.tsx', 'utf8')).toContain('splitFitsPaydays(paydays, todayDay, dueDay, noDays)');
   });
});

describe('loan request: payday first, no wrong price popup', () => {
   it('asks the payday as its own first screen, and never nudges above the fixed 10%', async () => {
      const { readFileSync } = await import('node:fs');
      const src = readFileSync('src/views/dashboard/components/LoanRequestModal.tsx', 'utf8');
      expect(src).toContain('data-testid="loan-payday-step"');
      // The payday screen comes before "Why now?" and the income screens in the body's order.
      expect(src.indexOf(') : showPaydayFirst ? (')).toBeLessThan(src.indexOf(') : showWhyNowStep ? ('));
      expect(src.indexOf(') : showPaydayFirst ? (')).toBeLessThan(src.indexOf(') : showFrontStep ? ('));
      expect(src).toContain('if (fixedTermTotal != null) return null;');
      // A day off their payday: "Right after payday is safer" + one tap to the payday + 2; the calendar marks them.
      expect(src).toContain('<RepayDateField');
      expect(readFileSync('src/views/dashboard/components/RepayDateField.tsx', 'utf8')).toContain('<PaydayDateAdvice');
      expect(src).toContain('paydayDueSuggestion(paydays, today, selectedDate, noDays)');
      expect(src).toContain('<RepayDaySheet');
      const picker = readFileSync('src/views/dashboard/components/PaydayPicker.tsx', 'utf8');
      expect(picker).toContain('data-testid="payday-halves"');
   });
});
