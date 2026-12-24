import { describe, expect, it } from 'vitest';

import { nudgeText } from '../../supabase/functions/_shared/nudgeText';

const at = (iso: string) => Date.parse(iso);
const ZONE = 'Asia/Manila';
const single = {
   tracking_id: 'LOAN-1',
   total_repayment_amount: 22,
   repaid_amount: 0,
   repayment_status: 'Unpaid',
   due_date: '2026-12-25T00:00:00+00:00'
};
// $90 in three payments of $30; the loan's own due date is the last one's.
const parts = (more: object = {}) => ({
   tracking_id: 'LOAN-2',
   total_repayment_amount: 90,
   repaid_amount: 30,
   repayment_status: 'Partial',
   due_date: '2027-02-10T00:00:00+00:00',
   repayment_schedule: [
      { due: '2026-12-10', amount: 30 },
      { due: '2027-01-10', amount: 30 },
      { due: '2027-02-10', amount: 30 }
   ],
   ...more
});

describe('Nudge: a loan with one payment reads as it always did', () => {
   it('before and on the due day', () => {
      for (const now of ['2026-12-20T00:00:00Z', '2026-12-25T15:59:00Z']) {
         expect(nudgeText(single, ZONE, at(now))).toEqual({
            subject: 'Your Moodeng loan is coming due',
            intro: "This is a friendly reminder that your loan LOAN-1 is due on Dec 25, 2026, with $22.00 outstanding. Please make sure you're ready to repay on time.",
            dueDate: single.due_date,
            teamMoney: 'Outstanding: $22.00'
         });
      }
   });

   it('after it, with what they already paid taken off', () => {
      expect(nudgeText({ ...single, repaid_amount: 5 }, ZONE, at('2026-12-25T16:00:00Z'))).toEqual({
         subject: 'Your Moodeng loan is overdue',
         intro: 'This is a reminder that your loan LOAN-1 was due on Dec 25, 2026 and still has $17.00 outstanding. Please repay as soon as you can.',
         dueDate: single.due_date,
         teamMoney: 'Outstanding: $17.00'
      });
   });

   it('with a fee discount, and with a broken list of payments', () => {
      const off = { ...single, fee_discount_amount: 1, fee_discount_state: 'attached' };
      expect(nudgeText(off, ZONE, at('2026-12-20T00:00:00Z')).intro).toContain('with $21.00 outstanding');
      for (const repayment_schedule of [null, [], [{ due: 'soon', amount: 5 }], 'x']) {
         expect(nudgeText({ ...single, repayment_schedule }, ZONE, at('2026-12-20T00:00:00Z')).subject).toBe(
            'Your Moodeng loan is coming due'
         );
      }
   });
});

describe('Nudge: a loan paid back in parts goes by its next payment', () => {
   it('says which payment is coming, for its own money', () => {
      expect(nudgeText(parts(), ZONE, at('2027-01-10T15:59:00Z'))).toEqual({
         subject: 'Your Moodeng payment is coming due',
         intro: "This is a friendly reminder that payment 2 of 3 on your loan LOAN-2 is due on Jan 10, 2027: $30.00. Please make sure you're ready to repay on time. The rest of your loan is not due yet.",
         dueDate: '2027-01-10T00:00:00.000Z',
         teamMoney: 'Payment 2 of 3, asked for $30.00 · Whole loan: $60.00'
      });
   });

   it('says it was missed from the day after, and asks only for that payment', () => {
      expect(nudgeText(parts({ repaid_amount: 40 }), ZONE, at('2027-01-10T16:00:00Z'))).toEqual({
         subject: 'Your Moodeng payment is overdue',
         intro: 'This is a reminder that payment 2 of 3 on your loan LOAN-2 was due on Jan 10, 2027. Please pay $20.00 as soon as you can. The rest of your loan is not due yet.',
         dueDate: '2027-01-10T00:00:00.000Z',
         teamMoney: 'Payment 2 of 3, asked for $20.00 · Whole loan: $50.00'
      });
   });

   it('adds up several missed payments, and never says "not due yet" when all of it is due', () => {
      const two = nudgeText(parts({ repaid_amount: 0 }), ZONE, at('2027-01-10T16:00:00Z'));
      expect(two.intro).toBe(
         'This is a reminder that 2 payments on your loan LOAN-2 are overdue, the first since Dec 10, 2026. Please pay $60.00 as soon as you can. The rest of your loan is not due yet.'
      );
      const all = nudgeText(parts(), ZONE, at('2027-02-10T16:00:00Z'));
      expect(all.intro).toBe(
         'This is a reminder that 2 payments on your loan LOAN-2 are overdue, the first since Jan 10, 2027. Please pay $60.00 as soon as you can.'
      );
      expect(nudgeText(parts({ repaid_amount: 60 }), ZONE, at('2027-02-01T00:00:00Z')).intro).not.toContain('not due yet');
   });

   it("goes by the borrower's own time zone", () => {
      expect(nudgeText(parts(), 'Asia/Tokyo', at('2027-01-10T15:00:00Z')).subject).toBe('Your Moodeng payment is overdue');
      expect(nudgeText(parts(), 'Asia/Riyadh', at('2027-01-10T16:00:00Z')).subject).toBe('Your Moodeng payment is coming due');
   });
});
