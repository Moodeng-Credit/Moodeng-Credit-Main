// The server must save what borrowers finish at Repay (found 2026-12-05):
//  - the quiz's 4th answer ("which app do you use", q = 4) made the server refuse every quiz finish;
//  - a finished pinball was saved only at cash-out, so Repay showed the pinball on every repayment.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildBaseLessonEvent } from '@/views/baseLessons/events';
import { decideBaseLessons } from '@/views/baseLessons/placement';

const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261206000000_base_lesson_repay_saves.sql'), 'utf8');

describe('base_lesson_event saves Repay finishes', () => {
   it('accepts the quiz answers the app really sends (q 1 to 4)', () => {
      const sent = buildBaseLessonEvent({
         action: 'finish',
         kind: 'lesson',
         where: 'repay',
         app: 'GCrypto',
         lang: 'en',
         seconds: 40,
         log: {
            answers: [
               { q: 1, pick: 'base', ok: true },
               { q: 4, pick: 'GCrypto', ok: true }
            ]
         }
      });
      expect(sent.answers?.map((a) => a.q)).toEqual([1, 4]);
      expect(sql).toContain("(e ->> 'q')::numeric not in (1, 2, 3, 4)");
      expect(sql).not.toContain('not in (1, 2, 3)');
   });

   it('saves a pinball finished at Repay, so the next repayment is quiz + basket only', () => {
      expect(sql).toContain("v_kind = 'pinball' and v_where in ('cashout', 'repay')");
      const state = { enabled: true, lesson_passed_at: null, basket_done_at: null, history_cashout: true, history_repay: true };
      expect(decideBaseLessons({ where: 'repay', status: 'success', state: { ...state, pinball_done_at: null } })).toEqual([
         'lesson',
         'pinball',
         'basket'
      ]);
      expect(
         decideBaseLessons({ where: 'repay', status: 'success', state: { ...state, pinball_done_at: '2026-12-05T00:00:00Z' } })
      ).toEqual(['lesson', 'basket']);
   });

   it('fills pinball_done_at once for people who already finished a pinball at Repay', () => {
      expect(sql).toMatch(
         /update public\.base_lesson_progress[\s\S]*kind = 'pinball' and shown_at = 'repay' and status = 'finished'[\s\S]*pinball_done_at is null/
      );
   });
});
