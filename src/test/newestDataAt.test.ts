// An AI brief says it is old when they borrowed or sent a paper after it was written.
import { describe, expect, it } from 'vitest';

import { newestDataAt } from '@/app/admin/user/userDossierModel';

const at = (created_at: string | null) => ({ created_at });

describe('newestDataAt', () => {
   it('is the latest of their loans and papers, whatever way the time is written', () => {
      expect(
         newestDataAt({ loans: [at('2026-11-02T00:00:00Z')], income_docs: [at('2026-11-05T00:00:00Z'), at('2026-11-01T00:00:00Z')] })
      ).toBe('2026-11-05T00:00:00Z');
      // 23:30 in Manila is earlier than 16:00 UTC on the same day.
      expect(newestDataAt({ loans: [at('2026-11-05T23:30:00+08:00')], income_docs: [at('2026-11-05T16:00:00Z')] })).toBe(
         '2026-11-05T16:00:00Z'
      );
   });
   it('is nothing when there is nothing to compare with', () => {
      expect(newestDataAt({ loans: [], income_docs: [at(null)] })).toBeNull();
   });
});
