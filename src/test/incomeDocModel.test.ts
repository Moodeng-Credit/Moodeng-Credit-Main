import { describe, expect, it } from 'vitest';

import { incomeDocWaiting } from '@/app/admin/incomeDocModel';

describe('income docs waiting on a decision', () => {
   const doc = { decision: null, verdict: 'needs_review', risk: 'orange', user: { loan_access_status: 'approved' } };

   it('counts undecided sends', () => {
      expect(incomeDocWaiting(doc)).toBe(true);
      expect(incomeDocWaiting({ ...doc, decision: 'approved' })).toBe(false);
   });

   it('leaves out accounts already rejected (rejected is final)', () => {
      expect(incomeDocWaiting({ ...doc, user: { loan_access_status: 'rejected' } })).toBe(false);
   });

   it('leaves out sends back with the borrower to fix, unless they look risky', () => {
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'orange' })).toBe(false);
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'red' })).toBe(true);
   });

   it('keeps screenshots we could not read: the borrower is asked for the PDF, a person still looks', () => {
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'orange', resend_reason: 'photo_unclear' })).toBe(true);
      expect(incomeDocWaiting({ ...doc, verdict: 'resend', risk: 'orange', resend_reason: 'unreadable' })).toBe(false);
   });
});
