import { describe, expect, it } from 'vitest';

import { holdWords } from '@/app/admin/loanRequestHold';

describe('why a loan request is not on the board', () => {
   it('says nothing for a request lenders can see', () => expect(holdWords(null)).toBeNull());
   it('names the reasons we know, and never leaves an unknown one out', () => {
      expect(holdWords('awaiting_proof')?.badge).toBe('Waiting for papers');
      expect(holdWords('awaiting_call')?.badge).toBe('Waiting for the call');
      expect(holdWords('over_cap')?.badge).toBe('Over their cap');
      expect(holdWords('team_check')?.badge).toBe('A person must look');
      expect(holdWords('something_new')?.badge).toBe('On hold');
   });
});
