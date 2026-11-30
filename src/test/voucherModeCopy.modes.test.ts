import { createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MooSpinCard } from '@/app/chomp/page';
import SpinPage, { ResultSheet } from '@/app/spin/page';
import { LocalizationProvider } from '@/i18n';
import { SPIN_PREVIEW_STATE } from '@/lib/spinWheel';
import { MILESTONE_CASES, PROFILE_STATES, SPIN_RESULTS } from '@/test/fixtures/voucherModeCases';
import { DASHBOARD_V2_ASSETS } from '@/views/dashboard-v2/assets';
import { PANDESAL_REMINDERS_BODY, TurnOnRemindersBanner } from '@/views/dashboard-v2/components/DashboardV2Banners';
import { RepayStreakCelebration } from '@/views/dashboard-v2/components/RepayStreak';
import DashboardV2Milestones, { pandesalRowReward } from '@/views/dashboard-v2/DashboardV2Milestones';
import {
   getRewardRuleCopy,
   PANDESAL_RULE_COPY,
   PHP_REWARD,
   type StreakRewardUnit,
   type VoucherState
} from '@/views/dashboard-v2/dashboardV2Model';
import type { SpinPandesal } from '@/views/pandesal/entry';
import type { PandesalClaim } from '@/views/pandesal/types';
import { OwnFirstRewardCard } from '@/views/user-profile/OwnFirstRewardCard';

// Voucher-mode follow-up (2026-12-01): every surface it touches, in BOTH modes. Vouchers mode must render the
// fixtures written before the change (src/test/fixtures/voucher-mode, voucherModeCopy.fixtures.test.ts); Pandesal
// mode (my_pandesal().rewards_mode = 'pandesal') must never promise food or a voucher, and its numbers come from the
// server (stubbed here with the defaults: 10 / 15 / 25, growth 200 -> 50, 400 -> 75). Made-up data.

const mode = vi.hoisted(() => ({
   unit: { kind: 'php' } as unknown,
   pandesal: false,
   firstClaim: null as unknown,
   spin: null as unknown
}));
vi.mock('@/views/pandesal/entry', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/views/pandesal/entry')>()),
   useStreakRewardUnit: () => mode.unit,
   useRewardsArePandesal: () => mode.pandesal,
   useFirstOnTimeClaim: () => mode.firstClaim,
   useSpinPandesal: () => mode.spin
}));
vi.mock('@/hooks/useFriendReferrals', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@/hooks/useFriendReferrals')>()),
   useRewardsAfterRepayment: () => ({ rewards: null, isReady: false })
}));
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

const PANDESAL: StreakRewardUnit = { kind: 'pandesal', byStep: { 1: 10, 3: 15, 5: 25 }, byPandesal: { 200: 50, 400: 75 } };
const FIX = 'src/test/fixtures/voucher-mode';
const fixture = (name: string) => readFileSync(`${FIX}/${name}`, 'utf8');
const html = (el: ReactElement, locale: 'en' | 'fil' = 'en') =>
   renderToStaticMarkup(createElement(LocalizationProvider, { initialLocale: locale } as never, createElement(MemoryRouter, null, el)));
const STORE = { getState: () => ({ auth: { user: null } }), subscribe: () => () => undefined, dispatch: () => undefined };
const withApp = (el: ReactElement) =>
   createElement(Provider, { store: STORE } as never, createElement(QueryClientProvider, { client: new QueryClient() }, el));
const pandesalMode = () => {
   mode.unit = PANDESAL;
   mode.pandesal = true;
};
// No food or voucher promise (a claimed real voucher keeps its card: checked separately).
const FOOD = /food|voucher|Jollibee|GrabMart|meal|🍗/i;

afterEach(() => {
   mode.unit = PHP_REWARD;
   mode.pandesal = false;
   mode.firstClaim = null;
   mode.spin = null;
   window.history.replaceState({}, '', '/');
});

describe('repay screen note and paid-early card (S7, S6)', () => {
   it('vouchers mode: the model reads exactly as the fixture', () => {
      const out = Object.fromEntries(
         ['en', 'fil', 'id', 'th', 'vi'].map((l) => {
            const c = getRewardRuleCopy(l, PHP_REWARD);
            return [l, { ...c, countsFrom: c.countsFrom('Dec 1') }];
         })
      );
      expect(JSON.stringify(out, null, 2)).toBe(fixture('reward-rule-copy.json'));
   });
   it('pandesal mode: the streak reward, never food (the usual Pandesal still comes: DB section E)', () => {
      for (const l of ['en', 'fil', 'id']) {
         const c = getRewardRuleCopy(l, PANDESAL);
         expect(c.countsFrom('Dec 1')).not.toMatch(FOOD);
         expect(c.earlyPaidBody).not.toMatch(FOOD);
      }
      expect(getRewardRuleCopy('en', PANDESAL).countsFrom('Dec 1')).toBe('🥖 Streak Pandesal counts from Dec 1.');
      expect(getRewardRuleCopy('en', PANDESAL).earlyPaidBody).toBe(
         'Early payments still get your usual Pandesal, but not the streak reward. Want it anyway? Message us.'
      );
      expect(getRewardRuleCopy('fil', PANDESAL).countsFrom('Dis 1')).toBe(PANDESAL_RULE_COPY.fil.countsFrom('Dis 1'));
      // the other lines do not change
      expect(getRewardRuleCopy('en', PANDESAL).halfwayRule).toBe(getRewardRuleCopy('en').halfwayRule);
      // the early note under a loan's reward line agrees with the paid-early card
      expect(getRewardRuleCopy('en', PANDESAL).earlyNote).toBe(
         'Paying earlier is fine. You still get your usual Pandesal, but not the streak reward.'
      );
      expect(getRewardRuleCopy('en').earlyNote).toBe('Paying earlier is fine, but earns no reward');
      expect(readFileSync('src/views/dashboard-v2/components/DashboardV2Sections.tsx', 'utf8')).toContain(
         '{getRewardRuleCopy(locale, rewardUnit).earlyNote}'
      );
   });
   it('the repay screen passes the borrower’s mode to the note', () => {
      const src = readFileSync('src/views/repay/Repay.tsx', 'utf8');
      expect(src).toContain('const rewardUnit = useStreakRewardUnit(!usePreviewLoans);');
      expect(src).toContain('getRewardRuleCopy(locale, rewardUnit).countsFrom(rewardWindow.from)');
   });
   it('paid-early card: vouchers mode = fixture; pandesal mode = the streak reward words', () => {
      window.history.replaceState({}, '', '/repay-preview?paid=1&early=1');
      expect(html(createElement(RepayStreakCelebration, { isPreview: true }))).toBe(fixture('early-paid-card.en.html'));
      expect(html(createElement(RepayStreakCelebration, { isPreview: true }), 'fil')).toBe(fixture('early-paid-card.fil.html'));
      pandesalMode();
      const en = html(createElement(RepayStreakCelebration, { isPreview: true }));
      expect(en).toContain('Early payments still get your usual Pandesal, but not the streak reward.');
      expect(en).not.toMatch(FOOD);
      // Filipino (the app's ?lang=fil): vouchers mode keeps its words, Pandesal mode the draft.
      window.history.replaceState({}, '', '/repay-preview?paid=1&early=1&lang=fil');
      expect(html(createElement(RepayStreakCelebration, { isPreview: true }))).toContain('May karaniwang Pandesal ka pa rin');
      mode.unit = PHP_REWARD;
      expect(html(createElement(RepayStreakCelebration, { isPreview: true }))).toContain(
         'Walang food reward ang maagang bayad. Gusto mo pa rin? Mag-message sa amin.'
      );
      try {
         window.localStorage.clear();
      } catch {
         /* none */
      }
   });
});

describe('dashboard reminders banner (S8)', () => {
   const banner = (language: 'en' | 'fil', variant: 'enable' | 'blocked' | 'home-screen') =>
      html(createElement(TurnOnRemindersBanner, { language, variant, isBusy: false, onEnable: () => undefined }), language);
   it('vouchers mode: every variant = fixture', () => {
      for (const language of ['en', 'fil'] as const)
         for (const variant of ['enable', 'blocked', 'home-screen'] as const)
            expect(banner(language, variant)).toBe(fixture(`reminders-banner.${language}.${variant}.html`));
   });
   it('pandesal mode: "your streak and your Pandesal"; the other variants unchanged', () => {
      pandesalMode();
      expect(banner('en', 'enable')).toContain(PANDESAL_REMINDERS_BODY.en);
      expect(banner('fil', 'enable')).toContain(PANDESAL_REMINDERS_BODY.fil);
      expect(banner('en', 'enable')).not.toMatch(FOOD);
      expect(banner('en', 'blocked')).toBe(fixture('reminders-banner.en.blocked.html'));
      expect(banner('fil', 'home-screen')).toBe(fixture('reminders-banner.fil.home-screen.html'));
   });
});

describe('own profile card (S9)', () => {
   const card = (voucherState: VoucherState, streakBest = 0) =>
      html(createElement(OwnFirstRewardCard, { voucherState, streakBest, onClaimVoucher: () => undefined }));
   const CLAIM: PandesalClaim = { id: 'c1', kind: 'first_on_time', amount: 10 };
   it('vouchers mode: every state = the base markup fixture (also with a streak)', () => {
      for (const state of PROFILE_STATES) {
         expect(card(state)).toBe(fixture(`profile-card.${state}.html`));
         expect(card(state, 3)).toBe(fixture(`profile-card.${state}.html`));
      }
   });
   it('pandesal mode, the reward waits: "10 Pandesal" + Claim, no lock, no food', () => {
      pandesalMode();
      mode.firstClaim = CLAIM;
      const out = html(
         withApp(createElement(OwnFirstRewardCard, { voucherState: 'none', streakBest: 1, onClaimVoucher: () => undefined }))
      );
      expect(out).toContain('10 Pandesal');
      expect(out).toContain('Earned from your first on-time repayment');
      expect(out).toContain('data-testid="own-reward-claim"');
      expect(out).not.toContain(DASHBOARD_V2_ASSETS.lock);
      expect(out).toContain(DASHBOARD_V2_ASSETS.pandesal);
      expect(out).not.toMatch(FOOD);
   });
   it('pandesal mode, earned and already claimed (no claim row left): earned, NOT locked (the old bug)', () => {
      pandesalMode();
      const out = card('none', 1);
      expect(out).toContain('Earned from your first on-time repayment');
      expect(out).not.toContain(DASHBOARD_V2_ASSETS.lock);
      expect(out).not.toContain('own-reward-claim');
      expect(out).not.toMatch(FOOD);
   });
   it('pandesal mode, not earned yet: the lock and "to earn it"; amount from the server', () => {
      pandesalMode();
      const out = card('none', 0);
      expect(out).toContain('10 Pandesal');
      expect(out).toContain('Repay your first loan on time to earn it');
      expect(out).toContain(DASHBOARD_V2_ASSETS.lock);
      mode.unit = { kind: 'pandesal', byStep: {} };
      expect(card('none', 0)).toContain('>Pandesal<');
   });
   it('pandesal mode with a REAL voucher of theirs (grandfathered / being sent): the voucher card as before', () => {
      pandesalMode();
      for (const state of ['loading', 'claimable', 'pending', 'sent', 'rejected'] as const)
         expect(card(state, 1)).toBe(fixture(`profile-card.${state}.html`));
   });
   it('UserProfile renders this card with the server’s streak', () => {
      const src = readFileSync('src/views/user-profile/UserProfile.tsx', 'utf8');
      expect(src).toContain('<OwnFirstRewardCard');
      expect(src).toContain('streakBest={friendRewards.streak.best}');
      expect(src).not.toContain('₱50 food voucher');
   });
});

describe('Milestones page: streak and growth rows (S3)', () => {
   const render = (name: keyof typeof MILESTONE_CASES) => {
      page.model = MILESTONE_CASES[name];
      return html(createElement(DashboardV2Milestones));
   };
   const section = (out: string) => out.slice(out.indexOf('Grow Moodeng,'));
   it('vouchers mode: = fixture for every case', () => {
      for (const name of Object.keys(MILESTONE_CASES) as (keyof typeof MILESTONE_CASES)[])
         expect(render(name)).toBe(fixture(`milestones.${name}.html`));
   });
   it('pandesal mode: the server’s amounts (15 / 25, 50 / 75), reached rows Done, never a lock on them', () => {
      pandesalMode();
      const s = section(render('streak3Prime'));
      expect(s).toContain('Reward: 15 Pandesal');
      expect(s).toContain('Reward: 25 Pandesal');
      expect(s).toContain('Reward: 50 Pandesal');
      expect(s).toContain('Reward: 75 Pandesal');
      expect(s).not.toMatch(FOOD);
      // 3 in a row and the 200 row are reached: Done; 5 in a row (3/5) and the 400 row are not: locked.
      expect(s.match(/data-testid="milestone-row-done"/g)?.length).toBe(2);
      expect(s.match(new RegExp(DASHBOARD_V2_ASSETS.lock.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'), 'g'))?.length).toBe(2);
      expect(s).toContain('3/5');
      expect(s).toContain('>400<');
      expect(s).not.toContain('>200<');
      const all = section(render('all'));
      expect(all.match(/data-testid="milestone-row-done"/g)?.length).toBe(4);
      expect(all).not.toContain(DASHBOARD_V2_ASSETS.lock);
   });
   it('pandesal mode, amounts unknown (older server): "Pandesal" with no number', () => {
      pandesalMode();
      mode.unit = { kind: 'pandesal', byStep: {} };
      const s = section(render('nothing'));
      expect(s).toContain('Reward: Pandesal');
      expect(s).not.toMatch(/Reward: \d/);
   });
   it('the row rule', () => {
      expect(pandesalRowReward({ amountPhp: 100, step: null, minPandesal: 200 }, PANDESAL)).toBe('50 Pandesal');
      expect(pandesalRowReward({ amountPhp: 150, step: null, minPandesal: 400 }, PANDESAL)).toBe('75 Pandesal');
      expect(pandesalRowReward({ amountPhp: 50, step: 3, minPandesal: null }, PANDESAL)).toBe('15 Pandesal');
      expect(pandesalRowReward({ amountPhp: 100, step: null, minPandesal: 200 }, PHP_REWARD)).toBe('₱100 food');
   });
});

describe('Moo-Spin page and Shark Chomp card (P2, P3, P4, P6)', () => {
   // Server amounts (my_pandesal().reward_amounts.spin), deliberately not the client's old 25 / 50 map.
   const AMOUNTS: Record<string, number> = { food50: 26, locked50: 27, grab100: 51 };
   const PDL = {
      pandesalMode: true,
      wheelLabel: (p: string) => (AMOUNTS[p] ? String(AMOUNTS[p]) : null),
      prizeAmount: (p: string) => AMOUNTS[p] ?? null,
      isPandesalPrize: () => true
   } as unknown as SpinPandesal;
   it('vouchers mode: page, results and card = fixtures', () => {
      expect(html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)))).toBe(fixture('spin-page.html'));
      for (const r of SPIN_RESULTS)
         expect(html(createElement(ResultSheet, { result: r, onClaim: () => undefined, onClose: () => undefined }))).toBe(
            fixture(`spin-result.${r.prize}.html`)
         );
      expect(html(createElement(MooSpinCard))).toBe(fixture('chomp-moo-spin-card.html'));
   });
   it('vouchers mode: never "cash" on the page (the one intended change: food prize, ₱100 GrabMart / ₱50 food left)', () => {
      const out = html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)));
      expect(out).toContain('Free to play. One food prize per person every 30 days. Left this week: ₱100 GrabMart ×0, ₱50 food ×6.');
      expect(out).not.toMatch(/cash|bet\b|gambl|jackpot|win money/i);
   });
   it('pandesal mode: a prize from before their cutover is still theirs as a voucher and keeps its voucher name', () => {
      mode.spin = { ...PDL, claimFor: () => null, isPandesalPrize: () => false };
      const out = html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)));
      expect(out).toContain('₱50 food (next loan)');
   });
   it('vouchers mode with Pandesal prizes from a rollback (pdl present, mode vouchers): page header unchanged', () => {
      mode.spin = { ...PDL, pandesalMode: false, wheelLabel: () => null, claimFor: () => null, isPandesalPrize: () => false };
      const out = html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)));
      expect(out).toContain('Free food prizes. No catch.');
   });
   it('pandesal mode: "Free Pandesal prizes", results in Pandesal (locked prize too), no brand, no voucher window', () => {
      mode.spin = { ...PDL, claimFor: () => null };
      const out = html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)));
      expect(out).toContain('Free Pandesal prizes. No catch.');
      expect(out).not.toContain('Free food prizes');
      // footer: never "cash"; Pandesal amounts from the server, no peso amount anywhere on the page
      expect(out).toContain('Free to play. One big prize per person every 30 days.');
      expect(out).toContain('Left this week: 51 Pandesal ×0, 26 Pandesal ×6.');
      // the locked prize row (owner: "25 Pandesal (after your next on-time repayment)", amount from the server)
      expect(out).toContain('27 Pandesal (after your next on-time repayment)');
      expect(out).toContain('26 Pandesal');
      // (the only ₱ left is the sample campaign's money lesson, "put ₱100 aside": the post's text, not a prize)
      const noLesson = out.replace('Before you spend, put ₱100 aside. Small, every payday.', '').replace('Put ₱100 aside', '');
      expect(noLesson).not.toContain('₱');
      expect(out).not.toMatch(/cash|food/i);
      // a server without the amounts: no "Left this week" at all
      mode.spin = { ...PDL, claimFor: () => null, prizeAmount: () => null };
      const noAmounts = html(withApp(createElement(SpinPage, { sample: SPIN_PREVIEW_STATE } as never)));
      expect(noAmounts).not.toContain('Left this week');
      expect(noAmounts).toContain('Pandesal (after your next on-time repayment)');
      expect(noAmounts).not.toContain('₱50 food');
      mode.spin = { ...PDL, claimFor: () => null };
      const sheets = Object.fromEntries(
         SPIN_RESULTS.map((r) => [
            r.prize,
            html(createElement(ResultSheet, { result: r, pdl: PDL, onClaim: () => undefined, onClose: () => undefined }))
         ])
      );
      expect(sheets.grab100).toContain('You won 51 Pandesal!');
      expect(sheets.grab100).toContain('Tap Claim to add it to your Pandesal.');
      expect(sheets.grab100).toContain('Claim 51 Pandesal');
      expect(sheets.food50).toContain('You won 26 Pandesal!');
      expect(sheets.locked50).toContain('You won 27 Pandesal!');
      expect(sheets.locked50).toContain('It unlocks when your next loan is repaid on time.');
      for (const s of Object.values(sheets)) {
         expect(s).not.toMatch(FOOD);
         expect(s).not.toContain('14 days');
         expect(s).not.toContain('₱');
      }
      expect(sheets.none).toBe(fixture('spin-result.none.html'));
   });
   it('Shark Chomp level-3 card: "a chance at Pandesal" in pandesal mode only', () => {
      pandesalMode();
      const out = html(createElement(MooSpinCard));
      expect(out).toContain('Spin the real Moo-Spin wheel for a chance at Pandesal. One spin per person.');
      expect(out).not.toMatch(FOOD);
   });
});
