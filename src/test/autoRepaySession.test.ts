import { describe, expect, it } from 'vitest';

import { autoRepaySessionPlan, readRegisteredSession } from '@/lib/web3/openfort/autoRepaySession';

const day = 86_400_000;
const now = Date.parse('2026-03-01T00:00:00Z');
const at = (d: number) => new Date(now + d * day);
// A loan due in 30 days with one payment: a new registration would ask for due + 45 days and 4 calls.
const ask = { validUntil: at(75), callLimit: 4 };

describe('auto-pay key on a later loan', () => {
   it('registers when the wallet has no key', () => {
      expect(readRegisteredSession(null)).toBeNull();
      expect(readRegisteredSession([0, 0, 0, false, false, '0x0'])).toBeNull();
      expect(autoRepaySessionPlan(null, ask, now)).toBe('register');
   });
   it("uses loan 1's registration for loan 2 (it cannot be registered twice)", () => {
      const s = readRegisteredSession([0, at(45).getTime() / 1000, 3, false, true, '0x0']);
      expect(s).toEqual({ validUntil: at(45), callsLeft: 3 });
      expect(autoRepaySessionPlan(s, ask, now)).toBe('reuse');
   });
   it('renews it when it ends before due day + 3 days (a payment can come a little late)', () => {
      expect(autoRepaySessionPlan({ validUntil: at(33), callsLeft: 3 }, ask, now)).toBe('reuse');
      expect(autoRepaySessionPlan({ validUntil: at(32), callsLeft: 3 }, ask, now)).toBe('renew');
      expect(autoRepaySessionPlan({ validUntil: at(30), callsLeft: 3 }, ask, now)).toBe('renew');
   });
   it('renews an expired one, also for a loan that is long overdue', () => {
      expect(autoRepaySessionPlan({ validUntil: at(-1), callsLeft: 4 }, { validUntil: at(14), callLimit: 4 }, now)).toBe('renew');
      // overdue: the key must still last a week, so it is renewed before it runs out
      expect(autoRepaySessionPlan({ validUntil: at(6), callsLeft: 4 }, { validUntil: at(14), callLimit: 4 }, now)).toBe('renew');
      expect(autoRepaySessionPlan({ validUntil: at(7), callsLeft: 4 }, { validUntil: at(14), callLimit: 4 }, now)).toBe('reuse');
   });
   it('renews it when it has fewer calls left than the loan has payments', () => {
      expect(autoRepaySessionPlan({ validUntil: at(60), callsLeft: 0 }, ask, now)).toBe('renew');
      expect(autoRepaySessionPlan({ validUntil: at(60), callsLeft: 1 }, ask, now)).toBe('reuse');
      expect(autoRepaySessionPlan({ validUntil: at(60), callsLeft: 1 }, { ...ask, callLimit: 5 }, now)).toBe('renew');
   });
});
