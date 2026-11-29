import { describe, expect, it } from 'vitest';

import { levelRewardArgs, parseLevelReward } from '@/lib/chompRewards';

describe('levelRewardArgs', () => {
   it('sends the session when there is one', () => {
      expect(levelRewardArgs(3, '6f1c2a4e-0000-4000-8000-000000000001')).toEqual({
         p_level: 3,
         p_session: '6f1c2a4e-0000-4000-8000-000000000001'
      });
   });

   it('no session: only p_level, the call older copies of the game make', () => {
      expect(levelRewardArgs(2, null)).toEqual({ p_level: 2 });
      expect(levelRewardArgs(2)).toEqual({ p_level: 2 });
      expect(levelRewardArgs(2, '')).toEqual({ p_level: 2 });
      expect('p_session' in levelRewardArgs(2, null)).toBe(false);
   });
});

describe('parseLevelReward', () => {
   it('a +$1 on a waiting spin', () => {
      expect(parseLevelReward({ points: 1, bonus: true, banked: false })).toEqual({ points: 1, bonus: true, banked: false });
   });

   it('a +$1 saved for the next spin', () => {
      expect(parseLevelReward({ points: 0, bonus: true, banked: true })).toEqual({ points: 0, bonus: true, banked: true });
   });

   it('points only: no Shark bonus line', () => {
      expect(parseLevelReward({ points: 1, bonus: false, banked: false })).toEqual({ points: 1, bonus: false, banked: false });
   });

   it('never shows "saved" without a bonus actually given', () => {
      expect(parseLevelReward({ points: 1, bonus: false, banked: true })).toEqual({ points: 1, bonus: false, banked: false });
   });

   it('nothing earned, not eligible, or junk: nothing to show', () => {
      expect(parseLevelReward({ points: 0, bonus: false, banked: false })).toBeNull();
      expect(parseLevelReward({ points: 0, bonus: false, banked: false, reason: 'not_eligible' })).toBeNull();
      expect(parseLevelReward({ bonus: 'true' })).toBeNull();
      expect(parseLevelReward(null)).toBeNull();
      expect(parseLevelReward('ok')).toBeNull();
   });
});

// The lucky try (20261129110000_game_lucky_try): what the app may read from the server's answer.
describe('lucky try parsing', () => {
   it('reads won / luck / limit / banked and nothing else', async () => {
      const { parseLevelReward, parseLuckyTry, parseGameLuck } = await import('@/lib/chompRewards');
      expect(parseLuckyTry({ won: true, luck: 3, limit: 26, chance: 25 })).toEqual({ won: true, luck: 3, limit: 26 });
      expect(parseLuckyTry({ won: true, luck: 2, banked: true })).toEqual({ won: true, luck: 2, banked: true });
      expect(parseLuckyTry({ won: false, luck: 9, limit: 30, banked: true })).toEqual({ won: false, luck: 1 });
      expect(parseLuckyTry(null)).toBeUndefined();
      expect(parseLuckyTry({ luck: 2 })).toBeUndefined();
      // A level with no points but a lucky try is still shown; the old Shark bonus fields stay false.
      expect(parseLevelReward({ points: 0, bonus: false, banked: false, lucky: { won: false, luck: 1 } })).toEqual({
         points: 0,
         bonus: false,
         banked: false,
         lucky: { won: false, luck: 1 }
      });
      expect(parseLevelReward({ points: 0, bonus: false, banked: false })).toBeNull();
      expect(parseGameLuck({ luck: 2, days: 6, pandesal: 45.9, tried_today: true })).toEqual({
         luck: 2,
         days: 6,
         pandesal: 45,
         triedToday: true
      });
      expect(parseGameLuck({ luck: 'x' })).toEqual({ luck: 1, days: 0, pandesal: 0, triedToday: false });
      expect(parseGameLuck(null)).toBeNull();
   });
});
