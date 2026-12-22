import { describe, expect, it } from 'vitest';

import '@/test/showRaiseAmounts';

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
   // Spec 6p (2026-11-30): a win may wait to be claimed. (A lost try's bar to a sure +$1 is gone since 2026-12-06.)
   it('a win that waits to be claimed carries the amount, never "the new limit"', async () => {
      const { parseLuckyTry, luckyTryLine } = await import('@/lib/chompRewards');
      const waiting = parseLuckyTry({ won: true, luck: 2, claim: true, amount: 1 });
      expect(waiting).toEqual({ won: true, luck: 2, claim: true, amount: 1 });
      // Even if a limit came along with it, it is not shown as moved.
      expect(parseLuckyTry({ won: true, luck: 2, claim: true, amount: 1, limit: 26 })).toEqual({
         won: true,
         luck: 2,
         claim: true,
         amount: 1
      });
      expect(parseLuckyTry({ won: true, luck: 2, claim: 'yes', limit: 26 })).toEqual({ won: true, luck: 2, limit: 26 });
      expect(parseLuckyTry({ won: false, luck: 1, claim: true, amount: 1 })).toEqual({ won: false, luck: 1 });
      const line = luckyTryLine(waiting as NonNullable<typeof waiting>);
      expect(line).toBe('🍀 You won! +$1 is waiting. Claim it on Home');
      expect(line).not.toMatch(/limit is now/i);
      // The old answers read as before.
      expect(luckyTryLine({ won: true, luck: 1, limit: 26 })).toBe('🍀 You won! +$1. Your limit is now $26');
      expect(luckyTryLine({ won: true, luck: 1, limit: 26 }, false)).toBe('🍀 You won! +$1 on your limit');
      expect(luckyTryLine({ won: true, luck: 1, banked: true })).toBe('🍀 You won! +$1 is saved for you');
      expect(luckyTryLine({ won: false, luck: 1 })).toBe('🍀 No win today. Try again tomorrow');
   });
   // D3 (owner, 2026-11-30): a win is only earned with a counted repayment in the last 30 days; else it is saved.
   it('a win saved until they repay: the exact line, with the real amount, and never "your limit"', async () => {
      const { parseLuckyTry, parseLevelReward, luckyTryLine } = await import('@/lib/chompRewards');
      const saved = parseLuckyTry({ won: true, luck: 1, banked: true, saved_needs_repay: true, amount: 1 });
      expect(saved).toEqual({ won: true, luck: 1, banked: true, savedNeedsRepay: true, amount: 1 });
      expect(luckyTryLine(saved as NonNullable<typeof saved>)).toBe('+$1 saved. Repay a loan on time to unlock it.');
      expect(luckyTryLine(saved as NonNullable<typeof saved>, false)).toBe('+$1 saved. Repay a loan on time to unlock it.');
      // A larger saved amount is said as it is; a missing or broken amount reads as 1.
      const three = parseLuckyTry({ won: true, luck: 3, banked: true, saved_needs_repay: true, amount: 3 });
      expect(luckyTryLine(three as NonNullable<typeof three>)).toBe('+$3 saved. Repay a loan on time to unlock it.');
      for (const amount of [undefined, null, 'x', 0, -2, Number.NaN]) {
         const odd = parseLuckyTry({ won: true, luck: 1, banked: true, saved_needs_repay: true, amount });
         expect(odd, String(amount)).toEqual({ won: true, luck: 1, banked: true, savedNeedsRepay: true, amount: 1 });
      }
      // Even if a limit came along, it is not shown as moved.
      expect(parseLuckyTry({ won: true, luck: 1, banked: true, saved_needs_repay: true, amount: 1, limit: 16 })).not.toHaveProperty('limit');
      // Only a plain true on a banked win counts; a lost try and a claimed win never read as "saved".
      expect(parseLuckyTry({ won: true, luck: 1, banked: true, saved_needs_repay: 'true' })).toEqual({ won: true, luck: 1, banked: true });
      expect(parseLuckyTry({ won: true, luck: 1, saved_needs_repay: true, limit: 16 })).toEqual({ won: true, luck: 1, limit: 16 });
      expect(parseLuckyTry({ won: false, luck: 1, banked: true, saved_needs_repay: true })).toEqual({ won: false, luck: 1 });
      expect(parseLuckyTry({ won: true, luck: 1, claim: true, amount: 1, banked: true, saved_needs_repay: true })).toEqual({
         won: true,
         luck: 1,
         banked: true,
         claim: true,
         amount: 1
      });
      // An older banked answer (at their top, or the month is used up) reads as before.
      expect(luckyTryLine({ won: true, luck: 1, banked: true })).toBe('🍀 You won! +$1 is saved for you');
      // Through the level reward, as the game gets it.
      const reward = parseLevelReward({
         points: 0,
         bonus: false,
         banked: false,
         lucky: { won: true, luck: 2, banked: true, saved_needs_repay: true, amount: 1 }
      });
      expect(reward?.lucky).toEqual({ won: true, luck: 2, banked: true, savedNeedsRepay: true, amount: 1 });
   });
   it('a win that could not be saved (their saved +$1s are full): nothing was added, and the line says so', async () => {
      const { parseLuckyTry, luckyTryLine } = await import('@/lib/chompRewards');
      const full = parseLuckyTry({ won: true, luck: 1, bank_full: true });
      expect(full).toEqual({ won: true, luck: 1, bankFull: true });
      const line = luckyTryLine(full as NonNullable<typeof full>);
      expect(line).toBe('🍀 You won, but your saved +$1s are full. This one was not added');
      expect(line).not.toMatch(/on your limit|is saved for you|limit is now/i);
      expect(parseLuckyTry({ won: true, luck: 1, bank_full: true, limit: 16 })).toEqual({ won: true, luck: 1, bankFull: true });
      expect(parseLuckyTry({ won: false, luck: 1, bank_full: true })).toEqual({ won: false, luck: 1 });
   });
   it('a lost try: always "Try again tomorrow"; the old bar to a sure +$1 is ignored (2026-12-06)', async () => {
      const { parseLuckyTry, parseLevelReward, luckyTryLine, LUCKY_TRY_LOST_LINE } = await import('@/lib/chompRewards');
      for (const raw of [
         { won: false, luck: 1, notches: 2, notches_for: 5, sure: false },
         { won: false, luck: 1, notches: 0, notches_for: 5, sure: true },
         { won: false, luck: 1, notches: 5, notches_for: 5, sure: false, sure_needs_repay: true },
         { won: false, luck: 1, notches: 'x', notches_for: 5, sure: 'true' }
      ]) {
         const lost = parseLuckyTry(raw);
         expect(lost).toEqual({ won: false, luck: 1 });
         expect(luckyTryLine(lost as NonNullable<typeof lost>)).toBe('🍀 No win today. Try again tomorrow');
         expect(luckyTryLine(lost as NonNullable<typeof lost>, true, 'fil')).toBe('🍀 Walang panalo ngayon. Subukan ulit bukas');
      }
      expect(LUCKY_TRY_LOST_LINE).toEqual({ en: '🍀 No win today. Try again tomorrow', fil: '🍀 Walang panalo ngayon. Subukan ulit bukas' });
      // Never on a win either.
      expect(parseLuckyTry({ won: true, luck: 1, limit: 26, notches: 2, notches_for: 5, sure: true, sure_needs_repay: true })).toEqual({
         won: true,
         luck: 1,
         limit: 26
      });
      // The whole answer of public.chomp_level_reward: the same.
      expect(
         parseLevelReward({ points: 0, bonus: false, lucky: { won: false, luck: 1, notches: 5, notches_for: 5, sure_needs_repay: true } })?.lucky
      ).toEqual({ won: false, luck: 1 });
      // A win line is unchanged by the locale (English, as before).
      expect(luckyTryLine({ won: true, luck: 1, banked: true }, true, 'fil')).toBe('🍀 You won! +$1 is saved for you');
   });
});
