import { describe, expect, it } from 'vitest';

import { holdWords } from '@/app/admin/loanRequestHold';

describe('why a loan request is not on the board', () => {
   it('says nothing for a request lenders can see', () => expect(holdWords(null)).toBeNull());
   it('names the reasons we know, and never leaves an unknown one out', () => {
      expect(holdWords('awaiting_proof')?.badge).toBe('Waiting for papers');
      expect(holdWords('awaiting_call')?.badge).toBe('Waiting for the call');
      expect(holdWords('over_cap')?.badge).toBe('Over their cap');
      expect(holdWords('team_check')?.badge).toBe('A person must look');
      expect(holdWords('something_new')?.badge).toBe('Held: something_new');
      expect(holdWords('something_new')?.text).toBe('Lenders can’t see it. A person must look.');
      expect(holdWords('on_hold')?.badge).toBe('Held: no reason saved');
   });
   it('says whose move each reason is', () => {
      const whose = (reasons: string[]) => reasons.map((r) => holdWords(r)?.whose);
      expect(new Set(whose(['awaiting_proof', 'awaiting_call', 'no_show']))).toEqual(new Set(['them']));
      expect(
         new Set(whose(['team_check', 'over_cap', 'rebooked', 'id_payout_in_progress', 'paid_scammer', 'team_hidden', 'risk_stop']))
      ).toEqual(new Set(['us']));
      expect(whose(['not_sent'])).toEqual(['system']);
   });
});
