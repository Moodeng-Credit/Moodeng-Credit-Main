import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { LocalizationProvider } from '@/i18n';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { MilestonePopup, PANDESAL_MILESTONE_COPY } from '@/views/dashboard-v2/components/DashboardV2Popups';
import MoreCard from '@/views/dashboard-v2/components/MoreCard';
import { milestoneIconIsCoupon, PHP_REWARD, type StreakRewardUnit } from '@/views/dashboard-v2/dashboardV2Model';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';

// The home's one milestone row follows the rewards mode like the Milestones page does:
// "₱50 food voucher" + the coupon in vouchers mode (unchanged), the Pandesal amount + the Pandesal
// picture once my_pandesal().rewards_mode is "pandesal" (fix round 2026-11-30, browser run W1).
const unit = vi.hoisted(() => ({ current: { kind: 'php' } as unknown }));
const bakery = vi.hoisted(() => ({ on: false }));
vi.mock('@/views/pandesal/entry', () => ({ useStreakRewardUnit: () => unit.current, useBakeryOn: () => bakery.on, BAKERY_PATH: '/bakery' }));

// Home shows one milestone: here the voucher one is the next still open.
const model = {
   ...SAMPLE_STATES.verified,
   allMilestones: SAMPLE_STATES.verified.allMilestones.map((m) => ({ ...m, status: m.isVoucher ? ('next' as const) : ('unlocked' as const) }))
};
const render = () =>
   renderToStaticMarkup(
      createElement(
         LocalizationProvider,
         null,
         createElement(
            MemoryRouter,
            null,
            createElement(MoreCard, {
               model,
               copy: homeCopy('en'),
               language: 'en',
               voucherState: 'none',
               allMilestonesHref: '/x',
               onGet: () => undefined,
               onClaim: () => undefined
            })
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
      expect(html).toContain('>₱50 food voucher</p>');
      expect(html).toContain(DASHBOARD_V2_ASSETS.coupon);
   });
   it('pandesal mode: the Pandesal amount and the Pandesal picture, no voucher word on the row', () => {
      unit.current = PANDESAL;
      const html = render();
      expect(html).toContain('>10 Pandesal</p>');
      expect(html).not.toContain('food voucher');
      expect(html).not.toContain(DASHBOARD_V2_ASSETS.coupon);
   });
   it('the picture rule', () => {
      expect(milestoneIconIsCoupon({ isVoucher: true }, PHP_REWARD)).toBe(true);
      expect(milestoneIconIsCoupon({ isVoucher: true }, PANDESAL)).toBe(false);
      expect(milestoneIconIsCoupon({ isVoucher: false }, PHP_REWARD)).toBe(false);
   });
});

// The milestone's pop-up (fix round 2026-11-30, owner: "Repay On Time & Earn Voucher"): Pandesal words, the
// server's amount, the pandesal picture and "Open the bakery" only while the bakery is on.
describe('the voucher milestone pop-up follows the rewards mode', () => {
   const popup = (o: { bakery?: boolean; locale?: 'en' | 'fil'; verified?: boolean } = {}) => {
      bakery.on = Boolean(o.bakery);
      return renderToStaticMarkup(
         createElement(
            LocalizationProvider,
            o.locale ? ({ initialLocale: o.locale } as never) : null,
            createElement(
               MemoryRouter,
               null,
               createElement(MilestonePopup, {
                  milestone: voucherRow!,
                  isVerified: o.verified ?? true,
                  onClose: () => undefined,
                  onVerify: () => undefined,
                  rewardModeEnabled: true
               })
            )
         )
      );
   };
   it('vouchers mode: exactly the old popup (eat on us, food voucher, ₱50, coupon, Earn Voucher)', () => {
      unit.current = PHP_REWARD;
      const html = popup({ bakery: true });
      for (const s of ['Repay on time, eat on us.', 'A food voucher for your first on-time repayment!', '₱50', 'Repay On Time &amp; Earn Voucher', DASHBOARD_V2_ASSETS.coupon])
         expect(html).toContain(s);
      expect(html).not.toContain('Pandesal');
   });
   it('pandesal mode, bakery off: Pandesal words with the server amount, the Repay CTA renamed, no coupon, no voucher', () => {
      unit.current = PANDESAL;
      const html = popup();
      expect(html).toContain('Pay on time, earn Pandesal.');
      expect(html).toContain('Get 10 Pandesal for your first on-time repayment. Spend it at the bakery.');
      expect(html).toContain('Repay On Time &amp; Earn Pandesal');
      expect(html).not.toContain('Open the bakery');
      expect(html).toContain(DASHBOARD_V2_ASSETS.pandesalLarge);
      expect(html).not.toContain(DASHBOARD_V2_ASSETS.coupon);
      expect(html).not.toMatch(/voucher|₱50|eat on us/i);
   });
   it('pandesal mode, bakery on: ONE purple button "Open the bakery"', () => {
      unit.current = PANDESAL;
      const html = popup({ bakery: true });
      expect(html).toContain('Open the bakery');
      expect(html).not.toContain('Earn Pandesal</button>');
      expect((html.match(/<button/g) ?? []).length).toBeLessThanOrEqual(2); // the close (×) and the one main button
   });
   it('amount not known yet: no made-up number', () => {
      unit.current = { kind: 'pandesal', byStep: {} } as StreakRewardUnit;
      const html = popup();
      expect(html).toContain('Get Pandesal for your first on-time repayment.');
      expect(html).not.toMatch(/\+<\/span><span[^>]*>\d/);
   });
   it('Filipino (draft for the native check)', () => {
      expect(PANDESAL_MILESTONE_COPY.fil.line(10)).toBe('Makakuha ng 10 Pandesal sa una mong on-time na bayad. I-trade ito sa panaderya.');
      expect(PANDESAL_MILESTONE_COPY.fil.bakery).toBe('Buksan ang panaderya');
   });
});
