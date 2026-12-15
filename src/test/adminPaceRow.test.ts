import { describe, expect, it } from 'vitest';

import { luckyText, paceSummary, questsText } from '@/app/admin/user/PaceRow';

// The team's Pace row on /admin/user/:id (spec 6f). Team only. Made-up numbers.

describe('admin Pace row', () => {
   it('not held back: says so, and why when the rule is off or not for them', () => {
      expect(paceSummary({ mode: 'all', applies: true, level: 0, stored_limit: 35, paced_limit: 35 })).toBe('Not held back');
      // A level alone holds nothing: their last loan was already the whole limit.
      expect(paceSummary({ mode: 'all', applies: true, level: 2, stored_limit: 35, paced_limit: 35 })).toBe('Not held back');
      expect(paceSummary({ mode: 'off', applies: false, level: 0, stored_limit: 35, paced_limit: 35 })).toBe(
         'Not held back (this rule is switched off)'
      );
      expect(paceSummary({ mode: 'all', applies: false, level: 0, stored_limit: 35, paced_limit: 35 })).toBe(
         'Not held back (this rule does not cover them)'
      );
      expect(paceSummary({})).toBe('Not held back');
   });
   it('held: how much, why in plain words, and the quest', () => {
      const held = { mode: 'all', applies: true, level: 2, stored_limit: 20, paced_limit: 19 };
      expect(paceSummary(held)).toBe('Held at $19 (limit $20) because they repaid early 2 or more times in 30 days');
      expect(paceSummary({ ...held, quest: { id: 'quiz', available: true } })).toContain(' · quest: quiz, open now');
      expect(paceSummary({ ...held, quest: { id: 'quiz', available: false, opens_at: '2026-12-18T03:00:00Z' } })).toMatch(
         /quest: quiz, opens Dec 18, 2026, 10:00/
      );
      expect(paceSummary({ ...held, level: 1 })).toBe('Held at $19 (limit $20) because they repaid early in the last 30 days');
      expect(paceSummary(held)).not.toMatch(/level|paced|stored|—/);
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
