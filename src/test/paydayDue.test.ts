import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parsePaydayDue } from '@/hooks/usePaydayDue';

describe('payday due (public.my_payday_due, 20261213120000_payday_plus_one)', () => {
   it('switch on: their payday(s), whether they told us the exact day, and the server due day when it is 7..40 days out', () => {
      expect(parsePaydayDue({ on: true, due: '2027-01-21', days: 39, paydays: [20], exact: true })).toEqual({
         paydays: [20],
         exact: true,
         due: '2027-01-21',
         days: 39
      });
      expect(parsePaydayDue({ on: true, due: null, days: null, paydays: [], exact: false })).toEqual({ paydays: [], exact: false, due: null, days: null });
      // "My pay day changes": asked, no day.
      expect(parsePaydayDue({ on: true, due: null, days: null, paydays: [], exact: true })).toMatchObject({ paydays: [], exact: true });
      // The pre-screening's "15th and 30th": a payday, but not their exact answer yet.
      expect(parsePaydayDue({ on: true, due: '2027-01-16', days: 34, paydays: [15, 31], exact: false })).toMatchObject({ paydays: [15, 31], exact: false });
   });

   it('junk is dropped, never an error', () => {
      expect(parsePaydayDue({ on: true, due: '2027-01-02', days: 60, paydays: [40, 'x'] })).toEqual({ paydays: [], exact: false, due: null, days: null });
      expect(parsePaydayDue({ on: true, due: 'Jan 2', days: 32 })).toMatchObject({ due: null });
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
      expect(board).toContain('buildPaydaySplit(parsedRepaymentAmount, today, days.slice(0, 10), paydaysRef.current)');
   });
});
