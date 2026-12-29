import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { LYING_WORDS, savedFlag } from '@/app/admin/savedFlag';

describe('saved warnings on the pre-screening page', () => {
   it('an old line about lying down no longer says it is a reject', () => {
      expect(savedFlag('🛌 Lying down in the video — counts as a reject; your call (not auto-rejected)')).toBe(`🛌 ${LYING_WORDS}`);
      expect(savedFlag('🎰 Betting in the history')).toBe('🎰 Betting in the history');
   });
   it('says the same as the server', () => {
      expect(readFileSync('supabase/functions/_shared/prescreenV2.ts', 'utf8')).toContain(`LYING_WORDS = '${LYING_WORDS}'`);
   });
});
