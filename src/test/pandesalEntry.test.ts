import { readFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';

import { earnedByLoan } from '@/components/feeDiscount/EarlyPayerMedal';
import { getRepayRewardLine, getStreakCardCopy } from '@/views/dashboard-v2/dashboardV2Model';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import { RepayStreakCard, StreakSteps } from '@/views/dashboard-v2/components/RepayStreak';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { BakeryView } from '@/views/pandesal/BakeryPage';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { BakeryVisitLink, PandesalBasketChip, StreakPandesalClaim, TradePandesalLink, useHeroEarnedLabel, useSpinPandesal, useStreakRewardUnit } from '@/views/pandesal/entry';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';

// The entry points render NOTHING unless their server switch is on, and the three host screens' markup is then
// byte-for-byte what the base branch rendered (fixtures captured before any hook: src/test/fixtures/pandesal-entry).
// Plus: double taps on trade / claim / feed send one RPC. Mock server only; sample numbers.

const box = vi.hoisted(() => ({ total: 1, locale: 'en' }));
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/hooks/useLimitClaims', () => ({
   LIMIT_CLAIMS_QUERY_KEY: ['my-limit-claims'],
   useLimitClaims: () => ({ claims: { total: box.total, sureWaiting: false }, known: true }),
   useClaimLimitIncrease: () => ({
      isPending: false,
      isError: false,
      mutate: (_: unknown, o: { onSuccess: (r: unknown) => void }) => {
         box.total = 0;
         o.onSuccess({ claimed: 1, newLimit: 16 });
      }
   })
}));

const FIX = 'src/test/fixtures/pandesal-entry/';
const fixture = (name: string) => readFileSync(FIX + name, 'utf8');
const flush = async () => {
   for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let log: string[];
const mount = async (el: ReactElement, ...presets: string[]) => {
   log = [];
   const world = makeWorld(...presets);
   const api = createMockPandesalApi(world, { log });
   const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
   await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, el))));
   });
   await flush();
   return world;
};
/** Static markup (as the fixtures were captured) with the entry read already ANSWERED by the mock server. */
const staticWith = async (el: ReactElement, ...presets: string[]) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const summary = await api.summary();
   const client = new QueryClient();
   client.setQueryData(PANDESAL_KEYS.entry, entryFrom(summary, summary?.on.bakery ? await api.bakery() : null));
   return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, el))));
};
const click = async (el: Element | null) => {
   await act(async () => {
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
   });
};

beforeEach(() => {
   box.total = 1;
   box.locale = 'en';
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
});

const LOST = {
   amount: 0,
   toLimit: 12,
   // The bar to a sure +$1 is gone since 2026-12-06 (the fixture lost its notch bar, nothing else).
   lost: { title: 'Try again next time', body: 'No raise this time. Thank you for paying.' }
};

describe('switches off: the host screens are exactly the base branch', () => {
   for (const preset of ['off', 'broken']) {
      it(`limit claim card (${preset})`, async () => {
         expect(await staticWith(createElement(LimitClaimCard, {}), preset)).toBe(fixture('limit-claim-card.html'));
      });
      it(`limit card after the claim (${preset})`, async () => {
         await mount(createElement(LimitClaimCard, {}), preset);
         await click(host.querySelector('button'));
         await flush();
         expect(host.innerHTML).toBe(fixture('limit-claimed-card.html'));
      });
      it(`missed spin (${preset})`, async () => {
         expect(await staticWith(createElement(LimitSpinWheel, LOST), preset)).toBe(fixture('lost-wheel.html'));
      });
      it(`dashboard chip and paid-screen link render nothing (${preset})`, async () => {
         await mount(createElement('div', null, createElement(PandesalBasketChip, {}), createElement(BakeryVisitLink, {}), createElement(TradePandesalLink)), preset);
         expect(host.innerHTML).toBe('<div></div>');
      });
   }
   it('while the first read is still on its way: nothing either', async () => {
      const api = createMockPandesalApi(makeWorld('base'), { delayMs: 10_000 });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client: new QueryClient() },
               createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement('div', null, createElement(PandesalBasketChip, {}))))
            )
         );
      });
      expect(host.innerHTML).toBe('<div></div>');
   });
   it('the paid-screen link is not even asked for in preview (enabled=false)', async () => {
      await mount(createElement(BakeryVisitLink, { enabled: false }), 'base');
      expect(host.innerHTML).toBe('');
      expect(log).toEqual([]);
   });
});

describe('switches on: the ways in show up', () => {
   it('dashboard: the basket chip with "+$1 ready"', async () => {
      await mount(createElement(PandesalBasketChip, {}), 'base');
      const chip = host.querySelector('[data-testid=pandesal-chip]');
      expect(chip?.textContent).toBe('42 to spend · Trade+$1 ready');
      expect(chip?.getAttribute('aria-label')).toBe('Pandesal to spend: 42. Open the bakery');
   });
   it('dashboard: a waiting reward makes the badge "Claim" (Filipino: I-claim)', async () => {
      box.locale = 'fil';
      await mount(createElement(PandesalBasketChip, {}), 'reward');
      expect(host.querySelector('[data-badge=claim]')?.textContent).toBe('I-claim');
   });
   it('limit card (claimed) gets the quiet link; the missed spin\'s one button becomes "While you wait"', async () => {
      await mount(createElement(LimitClaimCard, {}), 'base');
      await click(host.querySelector('button'));
      await flush();
      expect(host.querySelector('[data-testid=trade-pandesal-link]')?.textContent).toBe('Want +$1? Trade Pandesal');
      expect(host.innerHTML).not.toBe(fixture('limit-claimed-card.html'));
      const wheel = await staticWith(createElement(LimitSpinWheel, LOST), 'base');
      expect(wheel).not.toBe(fixture('lost-wheel.html'));
      expect([...wheel.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(['While you wait']);
   });
});

describe('cards v2 look (VITE_CARDS_V2) keeps the hand-off', () => {
   afterEach(() => vi.unstubAllEnvs());
   it('a missed spin on the v2 spin card: "While you wait" with the hub on, its usual button with it off', async () => {
      vi.stubEnv('VITE_CARDS_V2', 'true');
      const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
      const on = await staticWith(createElement(LimitSpinWheel, LOST), 'base');
      const off = await staticWith(createElement(LimitSpinWheel, LOST), 'off');
      expect(on).toContain('data-testid="cards2-wyw"');
      expect(buttons(on)).toContain('While you wait');
      expect(off).not.toContain('cards2-wyw');
      expect(off).toContain('data-testid="cards2-nice"');
   });
});

describe('double taps send one request', () => {
   it('hub: feeding twice quickly feeds once', async () => {
      await mount(createElement(WaitHubView, { phpRate: 58.5 }), 'base');
      const feed = host.querySelector('[data-testid=hub-feed]');
      await act(async () => {
         feed?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         feed?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      expect(log.filter((f) => f === 'feed_moodeng')).toHaveLength(1);
      expect(host.querySelector('[data-testid=hub-feed]')?.textContent).toBe('Fed today');
   });
   it('bakery: claiming a reward twice quickly claims once', async () => {
      await mount(createElement(BakeryView), 'reward');
      const b = host.querySelector('[data-testid=bakery-claim]');
      await act(async () => {
         b?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         b?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      expect(log.filter((f) => f === 'claim_pandesal')).toHaveLength(1);
   });
   it('bakery: tap-twice trade sends one trade; more taps do nothing', async () => {
      const w = await mount(createElement(BakeryView), 'base');
      await click(host.querySelector('[data-testid=bakery-get]'));
      const trade = host.querySelector('[data-testid=bakery-trade]');
      expect(host.querySelector('[data-hint]')?.textContent).toBe('Hold the button to trade');
      await click(trade);
      expect(host.querySelector('[data-hint]')?.textContent).toBe('Tap again to trade');
      await act(async () => {
         trade?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         trade?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         trade?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await act(async () => new Promise((r) => setTimeout(r, 400)));
      await flush();
      expect(log.filter((f) => f === 'bakery_trade')).toHaveLength(1);
      expect(w.limit).toBe(16);
      expect(host.querySelector('[data-say]')?.textContent).toBe('Yay! Your limit went up.');
   });
});

// ── round 3: the hero's "earned" label, the streak in Pandesal mode (#2), the Moo-Spin page (#3), the medal (#11) ──
const STREAK = { current: 2, best: 2, nextStep: 3, toGo: 1, nextPhp: 50 };
const HERO = {
   model: SAMPLE_STATES.verified,
   copy: homeCopy('en'),
   showRealAvatar: false,
   onVerify: () => undefined,
   tiersOpen: false,
   onTiersOpenChange: () => undefined
};
function HeroWithHook() {
   return createElement(DashboardV2Hero, { ...HERO, pandesalEarnedLabel: useHeroEarnedLabel() });
}
/** The hero as every borrower without the bakery sees it. */
const plainHero = () => staticWith(createElement(DashboardV2Hero, HERO), 'off');
function StepsWithHook() {
   return createElement(StreakSteps, { streak: STREAK, unit: useStreakRewardUnit() });
}

describe('round 3: switches off / vouchers mode = the base markup', () => {
   it('vouchers mode (spending on): the streak card and steps are the base markup', async () => {
      expect(await staticWith(createElement(RepayStreakCard, { streak: STREAK, limit: 15, nextLimit: 25 }), 'vouchers')).toBe(fixture('repay-streak-card.html'));
      expect(await staticWith(createElement(StepsWithHook), 'vouchers')).toBe(fixture('streak-steps.html'));
   });
   it('hero, streak card, streak steps (off)', async () => {
      expect(await staticWith(createElement(HeroWithHook), 'off')).toBe(await plainHero());
      expect(await staticWith(createElement(RepayStreakCard, { streak: STREAK, limit: 15, nextLimit: 25 }), 'off')).toBe(fixture('repay-streak-card.html'));
      expect(await staticWith(createElement(StepsWithHook), 'off')).toBe(fixture('streak-steps.html'));
   });
   // Vouchers ended 2026-12-03: an unanswered or failed read must never promise food (2026-12-15).
   it('read failed: the hero is the base markup; the streak says Pandesal with no number, never food', async () => {
      expect(await staticWith(createElement(HeroWithHook), 'broken')).toBe(await plainHero());
      const card = await staticWith(createElement(RepayStreakCard, { streak: STREAK, limit: 15, nextLimit: 25 }), 'broken');
      expect(card).toContain('Next on-time payment → Pandesal');
      expect(card).not.toMatch(/₱|food/);
      const steps = await staticWith(createElement(StepsWithHook), 'broken');
      expect(steps).not.toMatch(/₱|>\+</);
   });
});

describe('round 3: on', () => {
   it('the hero labels its number "earned"; the chip "to spend"', async () => {
      const hero = await staticWith(createElement(HeroWithHook), 'base');
      expect(hero).toContain('142 earned');
      expect(hero).not.toBe(await plainHero());
   });
   it('Pandesal mode: the streak reads in Pandesal, from the server amounts', async () => {
      const card = await staticWith(createElement(RepayStreakCard, { streak: STREAK, limit: 15, nextLimit: 25 }), 'base');
      expect(card).toContain('Next on-time payment → 15 Pandesal');
      expect(card).not.toContain('₱');
      const steps = await staticWith(createElement(StepsWithHook), 'base');
      expect(steps).toContain('+10');
      expect(steps).toContain('+15');
      expect(steps).toContain('+25');
      expect(getStreakCardCopy(STREAK, 'en').caption).toBe('Next on-time payment → ₱50 food');
      expect(getRepayRewardLine({ ...STREAK, toGo: 1 }, 3, 'en', null, { kind: 'pandesal', byStep: { 3: 15 } })).toBe('Pay on time → 15 Pandesal');
      expect(getRepayRewardLine({ ...STREAK, toGo: 1 }, 3, 'fil', null, { kind: 'pandesal', byStep: {} })).toBe('Magbayad on time → Pandesal');
   });
   it('Pandesal mode: the paid screen claims the streak reward as Pandesal, once', async () => {
      await mount(createElement(StreakPandesalClaim, { className: 'x' }), 'streak_reward');
      const b = host.querySelector('[data-testid=streak-pandesal-claim]');
      expect(b?.textContent).toBe('Claim 15 Pandesal');
      await act(async () => {
         b?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         b?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      expect(log.filter((f) => f === 'claim_pandesal')).toHaveLength(1);
      expect(host.textContent).toBe('+15 Pandesal. Nice baking!');
   });
   it('vouchers mode: no Pandesal claim button', async () => {
      await mount(createElement(StreakPandesalClaim, { className: 'x' }), 'streak_reward', 'vouchers');
      expect(host.innerHTML).toBe('');
   });
   it('Moo-Spin page: Pandesal mode gives the claim and Pandesal labels; vouchers mode gives nothing', async () => {
      let seen: ReturnType<typeof useSpinPandesal> = null;
      function Probe() {
         seen = useSpinPandesal();
         return null;
      }
      await mount(createElement(Probe), 'spin_prize');
      expect(seen).not.toBeNull();
      expect(seen!.claimFor(0)).toMatchObject({ id: 'c-spin', amount: 25 });
      expect(seen!.wheelLabel('grab100')).toBe('50');
      expect(seen!.wheelLabel('food50')).toBe('25');
      expect(seen!.wheelLabel('none')).toBeNull();
      expect(await seen!.claim(seen!.claimFor(0)!)).toBe(25);
      act(() => root.unmount());
      root = createRoot(host);
      await mount(createElement(Probe), 'spin_prize', 'vouchers');
      expect(seen).toBeNull();
   });
   it('Moo-Spin page after a rollback to vouchers (pandesal-fixes): a prize given as Pandesal is still claimed as Pandesal, matched by its spin; other prizes keep the voucher form and labels', async () => {
      let seen: ReturnType<typeof useSpinPandesal> = null;
      function Probe() {
         seen = useSpinPandesal();
         return null;
      }
      await mount(createElement(Probe), 'spin_prize_ref', 'vouchers');
      expect(seen).not.toBeNull();
      expect(seen!.claimFor(0, 'spin-2')).toMatchObject({ id: 'c-spin2', amount: 50 });
      // another (voucher) prize is never mapped onto it by its position
      expect(seen!.claimFor(0, 'spin-other')).toBeNull();
      expect(seen!.voucherStillOk).toBe(true);
      expect(seen!.wheelLabel('grab100')).toBeNull();
      expect(await seen!.claimNewest('spin-2')).toBe(50);
      expect(log.filter((f) => f === 'claim_pandesal')).toHaveLength(1);
   });
   it('early-payer medal: a bakery coupon (not one of their loans) is not "You paid early"', () => {
      const mine = { enabled: true, available: true, earned_loan_id: 'bakery-1', earned_at: new Date().toISOString(), earned_amount: 1 };
      expect(earnedByLoan(mine, ['loan-1', 'loan-2'])).toBe(false);
      expect(earnedByLoan({ ...mine, earned_loan_id: 'loan-2' }, ['loan-1', 'loan-2'])).toBe(true);
      expect(earnedByLoan(mine, null)).toBe(true);
   });
});
