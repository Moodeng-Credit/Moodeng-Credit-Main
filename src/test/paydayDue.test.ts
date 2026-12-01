import { describe, expect, it } from 'vitest';

import { parsePaydayDue } from '@/hooks/usePaydayDue';

describe('payday due (20261202120000_payday_due)', () => {
   it('takes the server day only when the switch is on and it is a real 26..41-day date', () => {
      expect(parsePaydayDue({ on: true, due: '2027-01-02', days: 32 })).toEqual({ due: '2027-01-02', days: 32 });
      expect(parsePaydayDue({ on: true, due: null, days: null })).toBeNull();
      expect(parsePaydayDue({ on: false })).toBeNull();
      expect(parsePaydayDue({ on: true, due: '2027-01-02', days: 60 })).toBeNull();
      expect(parsePaydayDue({ on: true, due: 'Jan 2', days: 32 })).toBeNull();
      expect(parsePaydayDue(null)).toBeNull();
   });
});
