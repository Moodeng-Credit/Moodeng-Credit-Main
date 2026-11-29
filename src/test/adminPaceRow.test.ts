import { describe, expect, it } from 'vitest';

import { luckyText, paceSummary, questsText } from '@/app/admin/user/PaceRow';

// The team's Pace row on /admin/user/:id (spec 6f). Team only. Made-up numbers.

describe('admin Pace row', () => {
   it('off / not applying: says so, no paced number', () => {
      expect(paceSummary({ mode: 'off', applies: false, level: 0, stored_limit: 35, paced_limit: 35 })).toBe(
         'switched off · does not apply to them · level 0 · limit $35 (not paced)'
      );
   });
   it('paced: stored vs usable, the quest, first level 2', () => {
      const text = paceSummary({
         mode: 'test',
         applies: true,
         level: 2,
         stored_limit: 35,
         paced_limit: 26,
         quest: { id: 'quiz', available: true },
         first_level2_at: '2026-12-01T05:00:00Z'
      });
      expect(text).toContain('test list only · applies to them · level 2 · stored $35 → usable $26 · quest quiz open · first level 2 ');
   });
   it('last 5 quests and lucky tries', () => {
      const q = Array.from({ length: 7 }, (_, i) => ({ quest: 'chomp3', level: 1, bump: 2, limit_from: 25 + i, limit_to: 27 + i, created_at: '2026-12-01T05:00:00Z' }));
      expect(questsText(q).split(' · ')).toHaveLength(5);
      expect(questsText([])).toBe('none yet');
      expect(luckyText([{ won: true, applied_usd: 1, created_at: '2026-12-01T05:00:00Z' }, { won: false, created_at: '2026-12-01T05:00:00Z' }])).toMatch(
         /^won \+\$1 .* · no win /
      );
      expect(luckyText(null)).toBe('none yet');
   });
});
