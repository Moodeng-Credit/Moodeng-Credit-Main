import { act, createElement, type ReactElement } from 'react';

import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeModeProvider } from '@/components/ThemeModeProvider';

import { LADDER5_FROM } from '@/config/creditTiers';
import { CARD_SWITCHES_OFF, setCardSwitches } from '@/lib/cardSwitches';
import { luckyTryLine } from '@/lib/chompRewards';
import { earlyPlayView, type EarlySpinKind } from '@/lib/earlyRepayPlay';
import { PAID_GROW_PREVIEWS, previewMonthGrowth, previewPaidGrowth, previewRepayGrowth, REPAY_GROW_PREVIEWS } from '@/lib/limitGrowthPreview';
import EarlyRepayPlayCard from '@/views/dashboard-v2/components/EarlyRepayPlayCard';
import HomeLimitDial from '@/views/dashboard-v2/components/HomeLimitDial';
import LimitClaimCardV2 from '@/views/dashboard-v2/components/LimitClaimCardV2';
import { plusOneSpinView } from '@/views/dashboard-v2/components/LimitSpinPrompt';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import PayBlock from '@/views/dashboard-v2/components/PayBlock';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { getLimitLine } from '@/views/dashboard-v2/homeRules';
import { getLostSpinView, getSpinOffer, growsNowLine, SPIN_WAIT_COPY, spinNextLoanLine, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { chipView, doneView, entryFrom, shelfCards } from '@/views/pandesal/bakeryModel';
import { BakeryView } from '@/views/pandesal/BakeryPage';
import { TradePandesalLink } from '@/views/pandesal/entry';
import { createMockPandesalApi, makeWorld, type MockWorld } from '@/views/pandesal/mockApi';
import TodayCard from '@/views/pandesal/TodayCard';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';
import { getLimitStreakView } from '@/views/repay/PaidCarousel';
import { getPaidGrowthView } from '@/views/repay/PaidGrowthCard';
import { getRepayGrowthView } from '@/views/repay/RepayGrowthChoice';
import { goldCapMark, tansanText } from '@/views/tansan/strings';
import ProgressHistory from '@/views/user-profile/ProgressHistory';

import { limitUpNote } from '../../supabase/functions/_shared/limitUpMessage.ts';

// George, 2026-12-17 ("Yes, hide those"): before a repayment no screen says by how many dollars the limit will grow.
// This goes over every growth rule, every moment of a loan and both languages with the app's default (amounts
// hidden), and fails on any dollar amount that is not one the borrower already has. Most open loans are on the older
// rules, so those matter as much as the "+$1" one. Made-up loans.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));
// What waits to be claimed, and their own top, as the server would answer. Nothing waits unless a test says so.
const server = { claims: { total: 0, sureWaiting: false }, claimsKnown: true, answer: { claimed: 0, newLimit: 0 }, ceiling: 35 };
vi.mock('@/hooks/useLimitClaims', async (original) => ({
   ...(await original<object>()),
   useLimitClaims: () => ({ claims: server.claims, known: server.claimsKnown }),
   useClaimLimitIncrease: () => ({
      isPending: false,
      isError: false,
      mutate: (_: unknown, options?: { onSuccess?: (answer: unknown) => void }) => {
         server.claims = { total: 0, sureWaiting: false };
         options?.onSuccess?.(server.answer);
      }
   })
}));
vi.mock('@/hooks/useLimitCeiling', async (original) => ({
   ...(await original<object>()),
   useLimitCeilingState: () => ({ ceiling: { ceiling: server.ceiling }, known: true })
}));
vi.mock('@/hooks/useBorrowAgain', () => ({ useBorrowAgain: () => null }));

beforeEach(() => {
   setCardSwitches(CARD_SWITCHES_OFF);
   Object.assign(server, { claims: { total: 0, sureWaiting: false }, claimsKnown: true, answer: { claimed: 0, newLimit: 0 }, ceiling: 35 });
});

const DAY = 86_400_000;
const LIMIT = 15;
const OWED = 16.5;
const words = (html: string) =>
   html
      .replace(/<!-- -->/g, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
/** Every "$N" on the screen, and the two shapes a raise is written in. */
const expectNoRaise = (text: string, where: string, allowed: number[] = [LIMIT, OWED]) => {
   expect(text, where).not.toMatch(/\+\s?\$|→ ?\$|\$\d+\+/);
   const amounts = [...text.matchAll(/\$(\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]));
   expect(amounts.filter((amount) => !allowed.includes(amount)), `${where}: ${text}`).toEqual([]);
};

const due = (now: number, daysToDue: number, daysSinceFunded: number, principal: number): DashboardV2Due =>
   ({
      id: 'loan-1',
      amount: OWED,
      daysRemaining: daysToDue,
      deadline: new Date(now + daysToDue * DAY).toISOString(),
      rewardFrom: new Date(now - daysSinceFunded * DAY + ((daysToDue + daysSinceFunded) * DAY) / 2).toISOString(),
      fundedAt: new Date(now - daysSinceFunded * DAY).toISOString(),
      principal,
      zone: 'Asia/Manila',
      lenderName: 'a moo-lender',
      isOverdue: daysToDue < 0
   }) as DashboardV2Due;

const HOME_ANSWERS = [null, ...REPAY_GROW_PREVIEWS.map((state) => previewRepayGrowth(state, 'loan-1')), ...['0', '1', '3'].map((month) => previewMonthGrowth(month, 'loan-1'))];
const MOMENTS = {
   'just funded': [28, 2, LIMIT],
   early: [26, 4, LIMIT],
   'after day 7': [20, 10, LIMIT],
   best: [10, 20, LIMIT],
   late: [-2, 32, LIMIT],
   'less than the limit': [10, 20, 10],
   'no loan': null
} as const;

// (The whole page, every state: borrowerHome.test.ts.)
describe('the home: the limit and what to pay, every answer about growth, every moment of a loan', () => {
   const now = LADDER5_FROM + 40 * DAY;
   for (const lang of ['en', 'fil'] as const) {
      for (const [moment, loan] of Object.entries(MOMENTS)) {
         it(`${moment} (${lang})`, () => {
            locale.current = lang;
            const copy = homeCopy(lang);
            const dues = loan ? [due(now, loan[0], loan[1], loan[2])] : [];
            const model = { isVerified: true, creditLimit: LIMIT, creditInUse: loan?.[2] ?? 0, dues };
            for (const growth of HOME_ANSWERS) {
               const limitLine = getLimitLine(growth, dues, copy.limitLine);
               const text = words(
                  renderToStaticMarkup(
                     createElement(
                        QueryClientProvider,
                        { client: new QueryClient() },
                        createElement(
                           MemoryRouter,
                           null,
                           createElement(HomeLimitDial, { model, copy, onVerify: () => undefined, onRequest: () => undefined, nothingToPay: !loan }),
                           dues.length ? createElement(PayBlock, { dues, copy, limitLine }) : null
                        )
                     )
                  )
               );
               expect(text).toContain(`$${LIMIT}`);
               if (loan) expect(text).toContain('$16.50');
               if (moment === 'late' || !loan) expect(limitLine).toBeNull();
               expectNoRaise(text, `${moment} ${growth?.openLoan?.noneReason ?? growth?.openLoan?.phase}`, [LIMIT, OWED, 0, LIMIT - (loan?.[2] ?? 0)]);
            }
         });
      }
   }
   it('the sweep is not empty: some answers do give the line', () => {
      const dues = [due(now, 20, 10, LIMIT)];
      expect(HOME_ANSWERS.map((growth) => getLimitLine(growth, dues, homeCopy('en').limitLine)).filter(Boolean).length).toBeGreaterThan(2);
   });
});

describe('Repay and the paid screen', () => {
   it('the Repay card and chips, every state', () => {
      for (const lang of ['en', 'fil']) {
         for (const state of REPAY_GROW_PREVIEWS) {
            const view = getRepayGrowthView({ growth: previewRepayGrowth(state, 'loan-1'), paysInFull: true, loanId: 'loan-1', locale: lang });
            // "You're at your top limit, $25": the limit they have.
            if (view) expectNoRaise(JSON.stringify(view), `${state} ${lang}`, state === 'top' ? [25] : []);
         }
         expectNoRaise(spinNextLoanLine(getSpinOffer(LIMIT, 35), lang), `spin chip ${lang}`, []);
         expectNoRaise(growsNowLine(lang), `chip ${lang}`, []);
      }
   });
   it('the paid screen: no month bar, no monthly amount, and the streak names no dollars', () => {
      for (const lang of ['en', 'fil']) {
         for (const state of PAID_GROW_PREVIEWS) {
            const preview = previewPaidGrowth(state)!;
            const view = getPaidGrowthView({ growth: preview.growth, paid: preview.repayGrowth, flags: preview.levelUp, locale: lang });
            if (view && 'bar' in view) expect(view.bar, `${state} ${lang}`).toBe(false);
            // 'auto' = already on their limit, 'top' = the limit they have: not a promise.
            if (view && state !== 'auto' && state !== 'top') expectNoRaise(JSON.stringify(view), `${state} ${lang}`, []);
            const streak = getLimitStreakView(preview.growth, lang);
            if (streak) expectNoRaise(JSON.stringify(streak), `streak ${state} ${lang}`, []);
         }
      }
      expect(getLimitStreakView(previewPaidGrowth('one')!.growth)).toMatchObject({ line: '1 more on time: an extra limit increase', prize: '🎁' });
      expect(getPaidGrowthView({ growth: previewPaidGrowth('used')!.growth, paid: previewPaidGrowth('used')!.repayGrowth })).toMatchObject({
         headline: 'Paid on time. Thank you! 🦛'
      });
   });
});

// Owner, 2026-12-22: not how much, nor how high it can go, until they have repaid AND tapped Claim or finished their
// spin. Then the new number shows. The bakery, the spin wheels, the games, the claim card and their own history.
const LANGS = ['en', 'fil'] as const;
const showAmounts = () => setCardSwitches({ ...CARD_SWITCHES_OFF, raiseAmountHidden: false });

describe('the live screens, before and after the raise lands', () => {
   let host: HTMLDivElement;
   let root: Root;
   const settle = async () => {
      for (let i = 0; i < 8; i++) await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
   };
   const mount = async (element: ReactElement, world: MockWorld = makeWorld()) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const api = createMockPandesalApi(world);
      await act(async () =>
         root.render(
            createElement(QueryClientProvider, { client }, createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, element)))
         )
      );
      await settle();
   };
   const find = (selector: string) => document.body.querySelector<HTMLElement>(selector);
   const tap = async (selector: string) => {
      const element = find(selector);
      expect(element, selector).not.toBeNull();
      await act(async () => element?.click());
      await settle();
   };
   const screen = () => words(document.body.innerHTML.replace(/<style>[\s\S]*?<\/style>/g, ''));
   // Words a screen reader reads count too.
   const spoken = () => [...document.body.querySelectorAll('[aria-label]')].map((element) => element.getAttribute('aria-label')).join(' ');

   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      // Reduced motion: every wheel and trade is at its end state at once.
      Object.defineProperty(window, 'matchMedia', {
         configurable: true,
         value: (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} })
      });
      window.scrollTo = () => undefined;
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
      vi.useRealTimers();
      vi.restoreAllMocks();
   });

   for (const lang of LANGS) {
      it(`bakery: the shelf and the counter say a small boost for its price; the new limit shows after the trade, no top (${lang})`, async () => {
         locale.current = lang;
         await mount(createElement(BakeryView), makeWorld('enough'));
         const shelf = screen();
         expect(shelf).toContain(lang === 'fil' ? 'Maliit na dagdag sa limit mo' : 'A small limit boost');
         expect(shelf).not.toMatch(/This month|Ngayong buwan/);
         expect(find('.pips')).toBeNull();
         // The fee coupon is money off a fee, not a raise: it keeps its $1.
         expectNoRaise(shelf, `shelf ${lang}`, [1]);
         const price = shelfCards((await createMockPandesalApi(makeWorld('enough')).bakery())!, lang)[0].price;
         expect(shelf).toContain(String(price));
         await tap('[data-get="limit"]');
         expect(screen()).toContain(lang === 'fil' ? `I-trade ang ${price} Pandesal para sa maliit na dagdag` : `Trade ${price} Pandesal for a small limit boost?`);
         expect(find('[data-obj] em')?.textContent).toBe('↑');
         expectNoRaise(screen(), `counter ${lang}`, []);
         await tap('[data-testid="bakery-trade"]');
         await tap('[data-testid="bakery-trade"]');
         expect(find('[data-limit-shown]')?.textContent).toBe('$16');
         expect(find('[data-of]')).toBeNull();
         expect(find('[data-trail]')).toBeNull();
         expectNoRaise(screen(), `after the trade ${lang}`, [15, 16]);
      });

      it(`bakery: a won lucky try waits without a number, then Claim shows the new limit (${lang})`, async () => {
         locale.current = lang;
         await mount(createElement(BakeryView), Object.assign(makeWorld('enough'), { luckyWins: true }));
         await tap('[data-get="lucky"]');
         expectNoRaise(screen(), `lucky counter ${lang}`, []);
         await tap('[data-testid="bakery-trade"]');
         await tap('[data-testid="bakery-trade"]');
         expect(find('[data-testid="bakery-claim-limit"]')?.textContent).toBe(lang === 'fil' ? 'Kunin' : 'Claim');
         expectNoRaise(screen(), `lucky won ${lang}`, []);
         await tap('[data-testid="bakery-claim-limit"]');
         expect(find('[data-of]')?.textContent).toContain('$16');
      });

      it(`the ways in: "Want a small boost?" and the hub's waiting chip (${lang})`, async () => {
         locale.current = lang;
         await mount(createElement(TradePandesalLink), makeWorld('enough'));
         expect(find('[data-testid="trade-pandesal-link"]')).not.toBeNull();
         expectNoRaise(screen(), `want ${lang}`, []);
         await mount(createElement(WaitHubView, { phpRate: 58.5 }), makeWorld('other_raise'));
         expect(find('[data-chip="limit"]')?.textContent).toBe(lang === 'fil' ? 'May naghihintay na dagdag sa limit mo' : 'A limit boost is waiting');
      });

      it(`the spin card: stars until it lands, then the amount and the new limit, never the top (${lang})`, async () => {
         locale.current = lang;
         setCardSwitches({ ...CARD_SWITCHES_OFF, cardsV2: true });
         const again = lang === 'fil' ? /isa pa/ : /again/;
         await mount(
            createElement(LimitSpinWheel, { amount: 2, toLimit: 17, ceiling: 35, sliceValues: tierWheelSlices([1, 2], 2), teaser: false, sharkOffer: false })
         );
         const slices = () => [...document.body.querySelectorAll('[data-slice]')].map((slice) => slice.textContent);
         expect(slices()).toContain('★');
         expect(slices().some((label) => again.test(label ?? ''))).toBe(true);
         // No slice looks like the big one either.
         const fills = [...document.body.querySelectorAll('[data-slice]')]
            .filter((slice) => slice.textContent === '★')
            .map((slice) => slice.querySelector('path')?.getAttribute('fill'));
         expect(fills).not.toContain('#ff7f4c');
         expectNoRaise(`${screen()} ${spoken()}`, `spin card before ${lang}`);
         expect(find('[data-testid="cards2-path"]')).toBeNull();
         await tap('[data-testid="cards2-spin-hub"]');
         expect(slices().filter((label) => label?.includes('$'))).toEqual(['+$2']);
         expect(find('[data-testid="cards2-ticket"]')?.textContent).toContain('+$2');
         expect(find('[data-sign] .new')?.textContent).toBe('$17');
         expect(find('[data-testid="cards2-path"]')).toBeNull();
         expect(`${screen()} ${spoken()}`).not.toContain('$35');
      });

      it(`the first-look wheel: stars and "try again", then the amount; no bar to the next club, no "+$1" game offer (${lang})`, async () => {
         locale.current = lang;
         vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
         const show = (element: ReactElement) => act(async () => root.render(createElement(MemoryRouter, null, element)));
         await show(createElement(LimitSpinWheel, { amount: 3, toLimit: 21, ceiling: 35, teaser: false }));
         expect(screen()).toContain('★');
         expect(screen()).toContain(lang === 'fil' ? 'SUBOK' : 'TRY');
         expectNoRaise(`${screen()} ${spoken()}`, `wheel before ${lang}`, []);
         await act(async () => document.body.querySelector<HTMLElement>('[data-testid="limit-spin"] > button')?.click());
         expectNoRaise(screen(), `wheel turning ${lang}`, []);
         await act(async () => vi.advanceTimersByTime(3700));
         expect(find('[data-testid="limit-spin-amount"]')?.textContent).toBe('+$3');
         expect([...document.body.querySelectorAll('svg text')].filter((label) => label.textContent?.includes('$')).map((label) => label.textContent)).toEqual(['+$3']);
         expect(screen()).toContain(lang === 'fil' ? 'Bagong milestone' : 'New milestone');
         expect(screen()).toContain(lang === 'fil' ? 'Manalo ng bonus' : 'Win a bonus');
         expect(screen()).not.toMatch(/\$(20|25|30|35)\b|\+\$1/);
      });

      it(`a missed spin stays a miss: no amount anywhere (${lang})`, async () => {
         locale.current = lang;
         setCardSwitches({ ...CARD_SWITCHES_OFF, cardsV2: true });
         await mount(
            createElement(LimitSpinWheel, {
               amount: 0,
               toLimit: LIMIT,
               ceiling: 35,
               sliceValues: tierWheelSlices([1, 2]),
               teaser: false,
               lost: getLostSpinView({ locale: lang }),
               sharkOffer: false
            })
         );
         await tap('[data-testid="cards2-spin-hub"]');
         expect(find('[data-testid="limit-spin-lost"]')).not.toBeNull();
         expectNoRaise(`${screen()} ${spoken()}`, `miss ${lang}`);
      });

      it(`the daily wheel: "limit", open or locked, and its row afterwards, without dollars (${lang})`, async () => {
         locale.current = lang;
         for (const preset of ['limit_open', 'limit_week', 'limit_win']) {
            await mount(createElement(TodayCard, { key: preset }), makeWorld('today_fresh', preset));
            await tap('[data-testid="today-item-spin"]');
            expect(find('[data-testid="limit-spin"]'), preset).not.toBeNull();
            expectNoRaise(`${screen()} ${spoken()}`, `daily wheel ${preset} ${lang}`, []);
         }
      });

      it(`the claim card: no number before the tap, the new limit after it, never the top (${lang})`, async () => {
         locale.current = lang;
         Object.assign(server, { claims: { total: 2, sureWaiting: false }, answer: { claimed: 2, newLimit: 17 } });
         await mount(createElement(LimitClaimCardV2));
         expect(screen()).not.toMatch(/\$\d/);
         await tap('[data-testid="limit-claim-button"]');
         expect(find('[data-testid="growing-dial-number"]')?.textContent).toBe('$17');
         expect(find('[data-testid="cards2-path"]')).toBeNull();
         expect(`${screen()} ${spoken()}`).not.toContain('$35');
      });
   }

   it('not empty: with the amounts shown, the same screens do name them', async () => {
      locale.current = 'en';
      showAmounts();
      await mount(createElement(BakeryView), makeWorld('enough'));
      expect(screen()).toContain('+$1 on your limit');
      expect(screen()).toContain('This month: $1 of $3');
      setCardSwitches({ ...CARD_SWITCHES_OFF, cardsV2: true, raiseAmountHidden: false });
      await mount(createElement(LimitSpinWheel, { amount: 2, toLimit: 17, ceiling: 35, sliceValues: tierWheelSlices([1, 2], 2), teaser: false }));
      expect(screen()).toContain('+$2');
      // How high it can go is on no card any more, amounts shown or not.
      expect(screen()).not.toContain('$35');
   });
});

describe('the lines the games and cards say', () => {
   it('early repayment: the quest and the spin are named, the dollars are not', () => {
      for (const lang of LANGS) {
         for (const kind of ['chomp', 'quiz'] as const) {
            for (const spin of ['limit', 'plain', null] as EarlySpinKind[]) {
               const args = { language: lang, quest: { kind, available: true } as Parameters<typeof earlyPlayView>[0]['quest'], bump: 2, spin };
               const view = earlyPlayView(args);
               expect(view.quest).not.toBeNull();
               expectNoRaise(JSON.stringify(view), `${kind} ${spin} ${lang}`, []);
               expect(JSON.stringify(earlyPlayView({ ...args, hideAmount: false }))).toContain('+$2');
            }
         }
         const card = words(
            renderToStaticMarkup(
               createElement(
                  QueryClientProvider,
                  { client: new QueryClient() },
                  createElement(
                     MemoryRouter,
                     null,
                     createElement(EarlyRepayPlayCard, { language: lang, enabled: true, spinOnly: { title: 't', body: 'b', kind: 'limit' } })
                  )
               )
            )
         );
         expect(card).toContain(lang === 'fil' ? 'I-spin' : 'Spin for a chance');
         expectNoRaise(card, `spin only ${lang}`, []);
      }
   });
   it('the "for sure" spin: no dollars before it lands', () => {
      for (const lang of LANGS) {
         const view = plusOneSpinView({ on: true, tier: 2, slices: [1, 1, 2, 1], amount: 1, bonus: 0, lost: false, locale: lang });
         expect(view?.plusOne.line).toBeTruthy();
         expect(view?.plusOne.floorTitle).toBeTruthy();
         expectNoRaise(`${view?.plusOne.line} ${view?.plusOne.floorTitle}`, lang, []);
         // The wheel still gets the server's own slices.
         expect(view?.sliceValues).toEqual([1, 1, 2, 1]);
      }
   });
   it('the spin countdown offers a bonus, not "+$1"', () => {
      for (const lang of LANGS) expectNoRaise(SPIN_WAIT_COPY[lang].hChomp, lang, []);
      expect(readFileSync('src/views/dashboard-v2/components/LimitSpinPrompt.tsx', 'utf8')).toContain('hideAmount ? t.hChomp : t.chomp');
   });
   it('Shark Chomp: a win that waits has no number; one that landed says the new limit', () => {
      for (const lang of LANGS) {
         for (const lucky of [
            { won: true, luck: 1, claim: true, amount: 1 },
            { won: true, luck: 1, banked: true },
            { won: true, luck: 1, banked: true, savedNeedsRepay: true, amount: 3 },
            { won: true, luck: 1, bankFull: true }
         ] as Parameters<typeof luckyTryLine>[0][])
            expectNoRaise(luckyTryLine(lucky, true, lang), `${JSON.stringify(lucky)} ${lang}`, []);
         expect(luckyTryLine({ won: true, luck: 1, limit: 26 }, true, lang)).toContain('$26');
      }
   });
   it('the golden cap: an arrow under the liner until it is claimed; landed at once = its amount', () => {
      expect(goldCapMark({ amount: 1, newLimit: null })).toBe('↑');
      expect(goldCapMark({ amount: 1, newLimit: 16 })).toBe('+$1');
      expect(goldCapMark({ amount: 1, newLimit: null }, false)).toBe('+$1');
      for (const lang of LANGS) for (const key of ['hGoldL', 'hClaim', 'hWaiting'] as const) expectNoRaise(tansanText(lang, key), key, []);
      const page = readFileSync('src/views/tansan/TansanPage.tsx', 'utf8');
      expect(page).toContain("t(hideAmount ? 'hGoldL' : 'goldL')");
      expect(page).toContain("t(hideAmount ? 'hClaim' : 'claim')");
   });
   it("the bakery's other states: used-up wins, a kept win, the dashboard chip", async () => {
      const api = createMockPandesalApi(makeWorld('enough', 'wins_used'));
      const shelf = (await api.bakery())!;
      for (const lang of LANGS) {
         expectNoRaise(JSON.stringify(shelfCards(shelf, lang).filter((card) => card.id !== 'fee')), `wins used ${lang}`, []);
         const kept = { ok: true, item: 'lucky', result: { item: 'lucky', lucky: { won: true, outcome: 'banked', amount: 1, limit: null } } };
         expectNoRaise(JSON.stringify((doneView(kept as unknown as Parameters<typeof doneView>[0], shelf, lang) as { say: string }).say), `kept ${lang}`, []);
         const chip = chipView(entryFrom(await api.summary(), shelf), lang);
         expect(chip?.badgeKind).toBe('ready');
         expectNoRaise(JSON.stringify(chip), `chip ${lang}`, []);
      }
   });
});

describe('their own history and the messages', () => {
   const user = { id: 'u1', username: 'moo', createdAt: '2026-08-01T00:00:00.000Z', cs: 15, isDidit: 'ACTIVE' };
   const loan = {
      id: 'l1',
      borrowerUser: 'u1',
      lenderUser: 'x',
      loanAmount: 15,
      creditLimitAtRepayment: 15,
      totalRepaymentAmount: 16.5,
      repaidAmount: 16.5,
      loanStatus: 'Lent',
      repaymentStatus: 'Paid',
      createdAt: '2026-11-01T00:00:00.000Z',
      fundedAt: '2026-11-01T00:00:00.000Z',
      dueDate: '2026-11-20T00:00:00.000Z',
      repaidAt: '2026-11-18T00:00:00.000Z',
      updatedAt: '2026-11-18T00:00:00.000Z',
      status: 'Lent'
   };
   const history = (cs: number) => {
      const state = { auth: { user: { ...user, cs } }, loans: { loans: { gloans: [loan] } } };
      const store = configureStore({ reducer: () => state, middleware: (all) => all({ serializableCheck: false, immutableCheck: false }) });
      return words(
         renderToStaticMarkup(
            createElement(
               Provider,
               { store, children: null },
               createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, createElement(ThemeModeProvider, null, createElement(ProgressHistory))))
            )
         ).replace(/<style>[\s\S]*?<\/style>/g, '')
      );
   };
   it('no "Credit Limit Unlocked" row while the raise waits for Claim (or before we know); the row after it', () => {
      locale.current = 'en';
      server.claims = { total: 10, sureWaiting: false };
      expect(history(15)).toContain('Loan Repaid');
      expect(history(15)).not.toContain('Credit Limit Unlocked');
      server.claims = { total: 0, sureWaiting: false };
      server.claimsKnown = false;
      expect(history(15)).not.toContain('Credit Limit Unlocked');
      server.claimsKnown = true;
      expect(history(25)).toContain('Credit Limit Unlocked');
      // Switch off: as before, whatever waits.
      showAmounts();
      server.claims = { total: 10, sureWaiting: false };
      expect(history(15)).toContain('Credit Limit Unlocked');
   });
   it('the "updated from $X to $Y" template: never for a spin not watched or a raise not claimed', () => {
      expect(limitUpNote({ spinUnwatched: false, raiseWaits: false })).toEqual({ words: 'limit', amountTemplate: true });
      expect(limitUpNote({ spinUnwatched: true, raiseWaits: false })).toEqual({ words: 'spin', amountTemplate: false });
      expect(limitUpNote({ spinUnwatched: false, raiseWaits: true }).amountTemplate).toBe(false);
      const source = readFileSync('supabase/functions/admin-messenger/index.ts', 'utf8');
      const sends = [...source.matchAll(/([^\n]*)\n\s*\? await sendUtilityTemplate\(svc, psid, \{ name: 'moodeng_limit_up'/g)];
      expect(sends).toHaveLength(1);
      expect(sends[0][1]).toContain('note.amountTemplate');
   });
});
