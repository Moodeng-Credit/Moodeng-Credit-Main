import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { LocalizationProvider } from '@/i18n';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { MilestonesSection } from '@/views/dashboard-v2/components/DashboardV2Sections';
import { milestoneIconIsCoupon, PHP_REWARD, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';

// The dashboard's own "Reputation Milestones" row follows the rewards mode like the Milestones page does:
// "Reward: ₱50 food voucher" + the coupon in vouchers mode (unchanged), the Pandesal amount + the Pandesal
// picture once my_pandesal().rewards_mode is "pandesal" (fix round 2026-11-30, browser run W1).
const unit = vi.hoisted(() => ({ current: { kind: 'php' } as unknown }));
vi.mock('@/views/pandesal/entry', () => ({ useStreakRewardUnit: () => unit.current }));

const render = () =>
   renderToStaticMarkup(
      createElement(
         LocalizationProvider,
         null,
         createElement(
            MemoryRouter,
            null,
            createElement(MilestonesSection, { model: SAMPLE_STATES.verified, allMilestonesHref: '/x', onGet: () => undefined, onClaim: () => undefined })
         )
      )
   );
const PANDESAL: StreakRewardUnit = { kind: 'pandesal', byStep: { 1: 10, 3: 15, 5: 25 } };
const voucherRow = SAMPLE_STATES.verified.milestones.find((m) => m.isVoucher);

describe('dashboard milestones row: reward words and picture follow the rewards mode', () => {
   it('the sample has a voucher row to check', () => {
      expect(voucherRow?.reward).toBe('₱50 food voucher');
   });
   it('vouchers mode: exactly as before (food voucher, coupon)', () => {
      unit.current = PHP_REWARD;
      const html = render();
      expect(html).toContain('Reward: ₱50 food voucher');
      expect(html).toContain(DASHBOARD_V2_ASSETS.coupon);
   });
   it('pandesal mode: the Pandesal amount and the Pandesal picture, no voucher word on the row', () => {
      unit.current = PANDESAL;
      const html = render();
      expect(html).toContain('Reward: 10 Pandesal');
      expect(html).not.toContain('food voucher');
      expect(html).not.toContain(DASHBOARD_V2_ASSETS.coupon);
   });
   it('the picture rule', () => {
      expect(milestoneIconIsCoupon({ isVoucher: true }, PHP_REWARD)).toBe(true);
      expect(milestoneIconIsCoupon({ isVoucher: true }, PANDESAL)).toBe(false);
      expect(milestoneIconIsCoupon({ isVoucher: false }, PHP_REWARD)).toBe(false);
   });
});
