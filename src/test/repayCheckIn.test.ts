import { describe, expect, it } from 'vitest';

import {
   CHECK_IN_QUICK_REPLIES,
   CHECK_IN_REPLIES,
   CHECK_IN_TEXT,
   checkInTeamLine,
   parseCheckInReply,
   repaidBeforeSecondHalf,
   shouldSendCheckIn
} from '../../supabase/functions/_shared/repayCheckInText';

describe('check-in reply parser', () => {
   it.each([
      ['1', 1],
      ['2', 2],
      ['3', 3],
      [' 2. ', 2],
      ['3️⃣', 3],
      ['2!', 2],
      ['1 All good', 1],
      ['2 Money is tight', 2],
      ["3 I'd like a call", 3],
      ['3 I’d like a call', 3],
      ['2 – money is tight', 2],
      ['1 - all good', 1],
      ['all good', 1],
      ['Money is tight', 2],
      ['id like a call', 3]
   ] as const)('%s → %s', (text, n) => expect(parseCheckInReply(text)).toBe(n));

   it.each(['', '4', '12', '0', '2 all good', '1 money', 'ok', 'yes', 'thank you', 'how do I repay', '2 loans', null])(
      'not an answer: %s',
      (text) => expect(parseCheckInReply(text)).toBeNull()
   );

   it('every quick-reply title parses to its own number', () => {
      CHECK_IN_QUICK_REPLIES.forEach((title, i) => {
         expect(title.length).toBeLessThanOrEqual(20);
         expect(parseCheckInReply(title)).toBe(i + 1);
      });
   });
});

describe('check-in words', () => {
   it('the message and the three kind lines', () => {
      expect(CHECK_IN_TEXT).toBe("Thanks for paying! Is everything okay? Reply 1 – All good · 2 – Money is tight · 3 – I'd like a call");
      expect(CHECK_IN_REPLIES).toEqual({
         1: 'Glad to hear it.',
         2: "Thank you for telling us. We're here to help, a teammate will message you.",
         3: 'Okay, a teammate will message you to set a time.'
      });
      expect(checkInTeamLine('@someone', 2, '2')).toContain('@someone replied 2 – Money is tight');
   });
});

describe('when to send', () => {
   const now = Date.parse('2026-12-20T06:00:00Z');
   const early = (id: string, fundedDaysAgo: number, paidDaysAgo: number) => ({
      id,
      repayment_status: 'Paid',
      funded_at: new Date(now - fundedDaysAgo * 86_400_000).toISOString(),
      due_date: new Date(now + (30 - fundedDaysAgo) * 86_400_000).toISOString(),
      repaid_at: new Date(now - paidDaysAgo * 86_400_000).toISOString()
   });
   it('2nd first-half repayment in 30 days → send', () => {
      expect(repaidBeforeSecondHalf(early('a', 20, 17))).toBe(true);
      expect(shouldSendCheckIn({ loanId: 'b', loans: [early('a', 20, 17), early('b', 5, 0)], lastCheckInAt: null, now })).toBe(true);
   });
   it('first one, an older one, a recent check-in, or this one paid in its 2nd half → no', () => {
      expect(shouldSendCheckIn({ loanId: 'b', loans: [early('b', 5, 0)], lastCheckInAt: null, now })).toBe(false);
      expect(shouldSendCheckIn({ loanId: 'b', loans: [early('a', 60, 55), early('b', 5, 0)], lastCheckInAt: null, now })).toBe(false);
      expect(
         shouldSendCheckIn({
            loanId: 'b',
            loans: [early('a', 20, 17), early('b', 5, 0)],
            lastCheckInAt: new Date(now - 10 * 86_400_000).toISOString(),
            now
         })
      ).toBe(false);
      expect(shouldSendCheckIn({ loanId: 'b', loans: [early('a', 20, 17), early('b', 25, 0)], lastCheckInAt: null, now })).toBe(false);
   });
});
