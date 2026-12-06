import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DOC_MEANING, INCOME_DEFINITIONS, incomeStrength } from '@/lib/evidence/docMeaning';

// What each paper proves: the phone's copy (src/lib/evidence/docMeaning.ts) and the server's copy
// (supabase/functions/_shared/docMeaning.ts) must be the same file, byte for byte (it imports nothing), so the team
// pages and the AI readers never mean different things by "income proof". Same idea as intakeSync.test.ts.
describe('what each paper proves: phone and server copies agree', () => {
   it('the two copies are byte-identical', () => {
      expect(readFileSync('supabase/functions/_shared/docMeaning.ts', 'utf8')).toBe(readFileSync('src/lib/evidence/docMeaning.ts', 'utf8'));
   });

   it('the server copy gives the same table, levels and definitions', async () => {
      const server = await import('../../supabase/functions/_shared/docMeaning.ts');
      expect(server.DOC_MEANING).toEqual(DOC_MEANING);
      const docs = [
         { type: 'payslip', monthly_php: 18_000, employer: 'Bayside Foods Inc.' },
         { type: 'gcash_history', monthly_php: 17_500, sender: 'BAYSIDE FOODS' }
      ];
      expect(server.incomeStrength(docs)).toEqual(incomeStrength(docs));
      expect(INCOME_DEFINITIONS.trim().length).toBeGreaterThan(0);
      expect(server.INCOME_DEFINITIONS).toBe(INCOME_DEFINITIONS);
   });
});
