// Salary day on the request form: the due day lands 3 days after their salary (room for a late payroll), never
// sooner than 7 days from today, and a salary day so far out that the due day would pass 40 days isn't accepted.
import { describe, expect, it } from 'vitest';

import { dueDayAfterSalary, PICK_MAX_DAYS, SALARY_BUFFER_DAYS } from '@/lib/loanPricing';

describe('dueDayAfterSalary', () => {
   it('3 days after the salary', () => {
      expect(dueDayAfterSalary('2026-12-15', '2026-12-03')).toBe('2026-12-18');
      expect(dueDayAfterSalary('2026-12-30', '2026-12-03')).toBe('2027-01-02');
   });

   it('a salary in the next few days still gives at least 7 days', () => {
      expect(dueDayAfterSalary('2026-12-03', '2026-12-03')).toBe('2026-12-10');
      expect(dueDayAfterSalary('2026-12-05', '2026-12-03')).toBe('2026-12-10');
   });

   it('the last accepted salary day puts the due day on day 40', () => {
      expect(dueDayAfterSalary('2027-01-09', '2026-12-03')).toBe('2027-01-12');
      expect(PICK_MAX_DAYS - SALARY_BUFFER_DAYS).toBe(37);
   });

   it('refuses past days, days too far out and junk', () => {
      expect(dueDayAfterSalary('2026-12-02', '2026-12-03')).toBeNull();
      expect(dueDayAfterSalary('2027-01-10', '2026-12-03')).toBeNull();
      expect(dueDayAfterSalary('none', '2026-12-03')).toBeNull();
      expect(dueDayAfterSalary('', '2026-12-03')).toBeNull();
   });
});
