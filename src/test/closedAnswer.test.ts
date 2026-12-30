// The answer to someone turned down for good who writes back: kind, final, and never a reason (closedWords.ts).
import { describe, expect, it } from 'vitest';

import { isGoodbye } from '@/lib/goodbyeGate';

import { closedAnswer, turnedDownForGood } from '../../supabase/functions/_shared/closedWords';

const NEVER = /gambl|bet|casino|sugal|taya|sorry|pasensya|later|right now|sa ngayon|reject|declin|fail/i;

describe('closedAnswer', () => {
   for (const kind of ['applied', 'repaid'] as const) {
      for (const locale of ['en', 'fil'] as const) {
         for (const name of ['Ana', null]) {
            it(`${kind}, ${locale}, ${name ? 'with' : 'without'} a name: four paragraphs, no reason in them`, () => {
               const text = closedAnswer(kind, locale, name) ?? '';
               expect(text.startsWith(name ? 'Hi Ana 💜 ' : 'Hi 💜 ')).toBe(true);
               expect(text.split('\n\n')).toHaveLength(4);
               expect(text).not.toMatch(NEVER);
               expect(text).not.toMatch(/null|undefined/);
            });
         }
      }
   }

   it('says "you don\'t owe us anything" only to someone who repaid', () => {
      expect(closedAnswer('repaid', 'en', null)).toContain("You don't owe us anything");
      expect(closedAnswer('repaid', 'fil', null)).toContain('Wala kang utang sa amin');
      expect(closedAnswer('applied', 'en', null)).not.toContain('owe');
      expect(closedAnswer('applied', 'fil', null)).not.toContain('utang');
   });

   it('stays quiet for anyone who may still have money to pay', () => {
      for (const kind of ['owing', 'old_loan', 'unknown'] as const) expect(closedAnswer(kind, 'en', 'Ana')).toBeNull();
   });
});

it('turned down for good is the same rule as the goodbye screen', () => {
   for (const role of ['borrower', 'lender', null]) {
      for (const status of ['rejected', 'approved', 'pending', null]) {
         for (const retry of ['2027-02-01T00:00:00Z', null]) {
            const user = { id: 'u1', userRole: role ?? undefined, loanAccessStatus: status, loanAccessRetryAt: retry } as Parameters<
               typeof isGoodbye
            >[0];
            expect(turnedDownForGood({ user_role: role, loan_access_status: status, loan_access_retry_at: retry })).toBe(isGoodbye(user));
         }
      }
   }
});
