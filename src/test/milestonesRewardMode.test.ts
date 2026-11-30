import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

import { milestoneInMode } from '@/views/dashboard-v2/DashboardV2Milestones';
import { PHP_REWARD, streakRewardText, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import type { DashboardV2Milestone } from '@/views/dashboard-v2/types';

vi.mock('@/views/pandesal/entry', () => ({ useStreakRewardUnit: () => ({ kind: 'php' }) }));

// The Milestones page names a repayment reward the way every other screen does: Pandesal only when the server
// says pandesal for this person (voucher_rewards, my_pandesal().rewards_mode); today's words otherwise.
const PANDESAL: StreakRewardUnit = { kind: 'pandesal', byStep: { 1: 10, 3: 15, 5: 25 } };
const row = (over: Partial<DashboardV2Milestone>) =>
   ({ id: 'first-on-time-repayment', reward: '₱50 food voucher', isVoucher: true, ...over }) as DashboardV2Milestone;

describe('Milestones page: reward words follow voucher_rewards', () => {
   it('vouchers mode: unchanged', () => {
      expect(milestoneInMode(row({}), PHP_REWARD).reward).toBe('₱50 food voucher');
      expect(streakRewardText(50, 3, PHP_REWARD)).toBe('₱50 food');
   });
   it('pandesal mode: the Pandesal that replaces the voucher, from the server’s amounts', () => {
      expect(milestoneInMode(row({}), PANDESAL).reward).toBe('10 Pandesal');
      expect(streakRewardText(50, 3, PANDESAL)).toBe('15 Pandesal');
      expect(streakRewardText(100, null, PANDESAL)).toBe('Pandesal');
      // not a voucher row: untouched
      expect(milestoneInMode(row({ id: 'first-loan-request', reward: '+10 Pandesal', isVoucher: false }), PANDESAL).reward).toBe(
         '+10 Pandesal'
      );
   });
   it('the voucher rows of the page use the same rule', () => {
      const src = readFileSync('src/views/dashboard-v2/DashboardV2Milestones.tsx', 'utf8');
      expect(src).toContain('const rewardUnit = useStreakRewardUnit(isReal);');
      // (voucher-mode follow-up: the streak rows still go through streakRewardText, the growth rows use the server's
      //  my_pandesal().reward_amounts by the Pandesal they need: pandesalRowReward)
      expect(src).toMatch(/rewardUnit\.kind === 'pandesal' \?\s*\(?\s*<>Reward: \{pandesalRowReward\(tier, rewardUnit\)\}<\/>/);
      expect(src).toContain('return streakRewardText(row.amountPhp, row.step, unit);');
      expect(src).toContain('milestone={milestoneInMode(milestone, rewardUnit)}');
   });
});
