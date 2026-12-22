import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(`supabase/functions/support-chat/${f}`, 'utf8');

// Owner, 2026-12-06 and 2026-12-22: Coins.ph is gone. The chat kept saying "temporarily paused" for two weeks after the app stopped.
describe('the support chat and Coins.ph', () => {
   it.each(['knowledge.md', 'knowledge.ts'])('%s names it only in the answer for people who ask', (file) => {
      const text = read(file);
      const start = text.indexOf('Can I use Coins.ph?');
      expect(start).toBeGreaterThan(-1);
      const end = text.indexOf('Cashing out my loan to GCash', start);
      expect(end).toBeGreaterThan(start);
      expect(text.slice(start, end)).toContain('no longer works with Moodeng');
      expect(text.slice(0, start) + text.slice(end)).not.toMatch(/coins\.?ph|moneybees/i);
   });

   it('nothing says it is paused or coming back', () => {
      expect(read('knowledge.md') + read('index.ts')).not.toMatch(/temporarily paused|It will come back|when Coins\.ph is back/i);
   });
});
