import { createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MooSpinCard } from '@/app/chomp/page';
import SpinPage, { PrizeRow, ResultSheet } from '@/app/spin/page';
import { LocalizationProvider } from '@/i18n';
import type { MyRewards } from '@/lib/friendReferrals';
import { SPIN_PREVIEW_STATE, type SpinResult } from '@/lib/spinWheel';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { TurnOnRemindersBanner } from '@/views/dashboard-v2/components/DashboardV2Banners';
import { ClaimVoucherButton } from '@/views/dashboard-v2/components/DashboardV2Sections';
import DesignImage from '@/views/dashboard-v2/components/DesignImage';
import { RepayStreakCelebration } from '@/views/dashboard-v2/components/RepayStreak';
import { getRewardRuleCopy } from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2Milestones from '@/views/dashboard-v2/DashboardV2Milestones';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import type { DashboardV2Model } from '@/views/dashboard-v2/types';

// VOUCHERS MODE MUST STAY BYTE-IDENTICAL (follow-up "voucher-mode-copy", 2026-11-30). These fixtures were written
// on release/tiers-data-games 944d1362c BEFORE any copy changed (the only edit then: `export` on the spin page's
// ResultSheet / PrizeRow and Chomp's MooSpinCard so they can be rendered). Every surface the follow-up touches is
// rendered here the way a vouchers-mode borrower sees it (no rewards read = today's words); the files under
// src/test/fixtures/voucher-mode/ must never change. Made-up data.

// The repay screens' rewards read (redux + query client in the app): the paid screen's sample data instead.
vi.mock('@/hooks/useFriendReferrals', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/hooks/useFriendReferrals')>()),
   useRewardsAfterRepayment: () => ({ rewards: null, isReady: false })
}));

// The Milestones page's data (signed-in, real): a model per case.
const page = vi.hoisted(() => ({ model: null as unknown }));
vi.mock('@/views/dashboard-v2/useDashboardV2Preview', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/views/dashboard-v2/useDashboardV2Preview')>()),
   useDashboardV2Preview: () => ({
      model: page.model,
      previewState: 'real',
      isReal: true,
      isSignedIn: true,
      isReady: true,
      language: 'en',
      previewSearch: '',
      previewParams: false
   })
}));

const FIX = './fixtures/voucher-mode';
const withLocale = (locale: 'en' | 'fil', el: ReactElement) =>
   createElement(LocalizationProvider, { initialLocale: locale } as never, createElement(MemoryRouter, null, el));
const html = (el: ReactElement, locale: 'en' | 'fil' = 'en') => renderToStaticMarkup(withLocale(locale, el));
// Signed out (no redux user): the page renders its sample data only.
const STORE = { getState: () => ({ auth: { user: null } }), subscribe: () => () => undefined, dispatch: () => undefined };
const withQuery = (el: ReactElement) =>
   createElement(Provider, { store: STORE as never }, createElement(QueryClientProvider, { client: new QueryClient() }, el));

afterEach(() => {
   window.history.replaceState({}, '', '/');
});

describe('vouchers mode: the food-reward rule lines (repay screen, paid-early card)', () => {
   it('model copy, every locale', async () => {
      const out = Object.fromEntries(
         ['en', 'fil', 'id', 'th', 'vi'].map((l) => {
            const c = getRewardRuleCopy(l);
            return [l, { ...c, countsFrom: c.countsFrom('Dec 1') }];
         })
      );
      await expect(JSON.stringify(out, null, 2)).toMatchFileSnapshot(`${FIX}/reward-rule-copy.json`);
   });
   it('paid-early card on the paid screen (en / fil)', async () => {
      window.history.replaceState({}, '', '/repay-preview?paid=1&early=1');
      await expect(html(createElement(RepayStreakCelebration, { isPreview: true }))).toMatchFileSnapshot(`${FIX}/early-paid-card.en.html`);
      await expect(html(createElement(RepayStreakCelebration, { isPreview: true }), 'fil')).toMatchFileSnapshot(
         `${FIX}/early-paid-card.fil.html`
      );
   });
});

describe('vouchers mode: dashboard reminders banner', () => {
   for (const language of ['en', 'fil'] as const) {
      for (const variant of ['enable', 'blocked', 'home-screen'] as const) {
         it(`${language} ${variant}`, async () => {
            await expect(
               html(createElement(TurnOnRemindersBanner, { language, variant, isBusy: false, onEnable: () => undefined }), language)
            ).toMatchFileSnapshot(`${FIX}/reminders-banner.${language}.${variant}.html`);
         });
      }
   }
});

// UserProfile.tsx is too big to render here: the card's JSX is copied VERBATIM from 944d1362c
// (src/views/user-profile/UserProfile.tsx, the "food voucher, in the dashboard's yellow voucher style" block) and
// its markup for each state is the fixture. The follow-up's card must render the same markup in vouchers mode.
export const BASE_PROFILE_CARD = (ownVoucherState: 'loading' | 'claimable' | 'pending' | 'sent' | 'rejected' | 'none') => {
   const navigate = (_to: string) => undefined;
   return ownVoucherState === 'loading'
      ? createElement('div', { className: 'h-14 animate-pulse rounded-[12px] bg-[#fff8dc]' })
      : createElement(
           'div',
           {
              className: 'flex items-center gap-3 rounded-[12px] px-3 py-2.5',
              style: { backgroundImage: 'linear-gradient(90deg, #fff3a3 0%, #ffe27a 100%)' }
           },
           createElement(DesignImage, { src: DASHBOARD_V2_ASSETS.coupon, className: 'h-11 w-11 shrink-0 object-contain' }),
           createElement(
              'div',
              { className: 'min-w-0 flex-1' },
              createElement('p', { className: 'text-[16px] font-black italic leading-5 text-[#3c8248]' }, '₱50 food voucher'),
              createElement(
                 'p',
                 { className: 'text-[13px] font-medium leading-[18px] text-[#6f7d1d]' },
                 ownVoucherState === 'claimable'
                    ? 'Earned from your first on-time repayment'
                    : ownVoucherState === 'pending'
                      ? 'Claimed: we’re sending your code'
                      : ownVoucherState === 'sent'
                        ? 'Sent to your mobile'
                        : 'Repay your first loan on time to unlock it'
              )
           ),
           ownVoucherState === 'claimable'
              ? createElement(ClaimVoucherButton, { onClaim: () => navigate('/dashboard') })
              : ownVoucherState === 'none'
                ? createElement(DesignImage, { src: DASHBOARD_V2_ASSETS.lock, className: 'h-5 w-5 shrink-0 object-contain' })
                : null
        );
};
export const PROFILE_STATES = ['loading', 'claimable', 'pending', 'sent', 'rejected', 'none'] as const;

describe('vouchers mode: own profile food voucher card (verbatim base markup)', () => {
   for (const state of PROFILE_STATES) {
      it(state, async () => {
         await expect(html(BASE_PROFILE_CARD(state))).toMatchFileSnapshot(`${FIX}/profile-card.${state}.html`);
      });
   }
});

const rewards = (over: Partial<MyRewards['streak']>, extra: Partial<MyRewards> = {}): MyRewards => ({
   ...SAMPLE_STATES.verified.rewards,
   ...extra,
   streak: { ...SAMPLE_STATES.verified.rewards.streak, ...over }
});
export const MILESTONE_CASES: Record<string, DashboardV2Model> = {
   nothing: { ...SAMPLE_STATES.verified, pandesal: 40, rewards: rewards({ current: 1, best: 1 }) },
   streak3Prime: { ...SAMPLE_STATES.verified, pandesal: 250, rewards: rewards({ current: 3, best: 3 }) },
   all: { ...SAMPLE_STATES.verified, pandesal: 450, rewards: rewards({ current: 5, best: 5 }) }
};

describe('vouchers mode: Milestones page (streak and Prime / Apex rows)', () => {
   for (const [name, model] of Object.entries(MILESTONE_CASES)) {
      it(name, async () => {
         page.model = model;
         await expect(html(createElement(DashboardV2Milestones))).toMatchFileSnapshot(`${FIX}/milestones.${name}.html`);
      });
   }
});

export const SPIN_RESULTS: SpinResult[] = [
   { spinId: 's1', prize: 'grab100', amountPhp: 100, expiresAt: null, nextAt: null, test: false },
   { spinId: 's2', prize: 'food50', amountPhp: 50, expiresAt: null, nextAt: null, test: false },
   { spinId: 's3', prize: 'locked50', amountPhp: 50, expiresAt: null, nextAt: null, test: false },
   { spinId: 's4', prize: 'none', amountPhp: null, expiresAt: null, nextAt: null, test: false }
];

describe('vouchers mode: Moo-Spin page and Shark Chomp level-3 card', () => {
   it('page (sample data)', async () => {
      await expect(html(withQuery(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE })))).toMatchFileSnapshot(`${FIX}/spin-page.html`);
   });
   for (const r of SPIN_RESULTS) {
      it(`result sheet ${r.prize}`, async () => {
         await expect(html(createElement(ResultSheet, { result: r, onClaim: () => undefined, onClose: () => undefined }))).toMatchFileSnapshot(
            `${FIX}/spin-result.${r.prize}.html`
         );
      });
   }
   it('prize rows', async () => {
      const rows = SPIN_PREVIEW_STATE.prizes.concat([
         { id: 'p3', prize: 'grab100', amountPhp: 100, createdAt: '2026-11-20T10:00:00Z', expiresAt: null, status: 'claimed' }
      ]);
      await expect(
         html(createElement('ul', null, ...rows.map((win) => createElement(PrizeRow, { key: win.id, win, onClaim: () => undefined }))))
      ).toMatchFileSnapshot(`${FIX}/spin-prize-rows.html`);
   });
   it('Shark Chomp: You earned a Moo-Spin card', async () => {
      await expect(html(createElement(MooSpinCard))).toMatchFileSnapshot(`${FIX}/chomp-moo-spin-card.html`);
   });
});
