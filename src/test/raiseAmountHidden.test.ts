import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CARD_SWITCHES_OFF, parseCardSwitches, setCardSwitches } from '@/lib/cardSwitches';
import type { LimitGrowth } from '@/lib/limitGrowth';
import { previewMonthGrowth, previewRepayGrowth } from '@/lib/limitGrowthPreview';
import { isRaiseAmountHidden } from '@/lib/raiseAmountHidden';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { getTierOffer, tierNextLoanLine } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { goalLine } from '@/views/pandesal/TodayCard';
import { getRepayGrowthView } from '@/views/repay/RepayGrowthChoice';

// raise_amount_hidden (20261215110000): on (the default) = the app says WHEN paying grows the limit, never by how
// many dollars. Off = the amounts as before (the suites importing showRaiseAmounts cover that). Sample numbers only.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));

const LOAN = 'loan-1';
const ON = CARD_SWITCHES_OFF;
const SHOWN = { ...CARD_SWITCHES_OFF, raiseAmountHidden: false };
/** A raise in dollars: "+$2", "→ $17", "Limit $17". The limit they already have ("$15") is not one. */
const RAISE = /\+\$\d|→ \$\d|Limit \$\d|limit \+/;

afterEach(() => {
   setCardSwitches(CARD_SWITCHES_OFF);
   locale.current = 'en';
});

describe('the switch', () => {
   it('hidden by default; only a literal false shows the amounts; it does not move the other switches', () => {
      expect(isRaiseAmountHidden()).toBe(true);
      for (const answer of [null, {}, { raise_amount_hidden: 'off' }, { raise_amount_hidden: true }]) {
         expect(parseCardSwitches(answer)).toBe(CARD_SWITCHES_OFF);
      }
      expect(parseCardSwitches({ raise_amount_hidden: false })).toEqual(SHOWN);
      setCardSwitches(SHOWN);
      expect(isRaiseAmountHidden()).toBe(false);
      setCardSwitches(CARD_SWITCHES_OFF);
      expect(isRaiseAmountHidden()).toBe(true);
   });
});

describe('Repay card and chips', () => {
   const view = (param: string, hideAmount: boolean, lang = 'en') =>
      getRepayGrowthView({ growth: previewRepayGrowth(param, LOAN), paysInFull: true, loanId: LOAN, locale: lang, hideAmount });

   it('the choice keeps its two rows and dates, without dollars', () => {
      expect(view('early', true)).toEqual({
         kind: 'choice',
         title: 'Your limit grows when you pay',
         today: { when: 'Pay today', result: 'Your limit grows' },
         best: { when: 'Pay from Dec 21', result: 'Your limit grows more' }
      });
      expect(view('spin', true)).toMatchObject({ today: { result: 'Your limit grows + a spin 🎡' } });
   });
   it('no state says a raise in dollars, in English or Filipino', () => {
      for (const lang of ['en', 'fil']) {
         for (const param of ['early', 'spin', 'now', 'full', 'grace', 'notfull', 'late']) {
            const v = view(param, true, lang);
            if (v) expect(JSON.stringify(v), `${param} ${lang}`).not.toMatch(RAISE);
         }
      }
   });
   it('off: the amounts are there as before; the store is the default when nothing is passed', () => {
      expect(JSON.stringify(view('early', false))).toMatch(RAISE);
      setCardSwitches(ON);
      expect(
         JSON.stringify(getRepayGrowthView({ growth: previewRepayGrowth('early', LOAN), paysInFull: true, loanId: LOAN, locale: 'en' }))
      ).not.toMatch(RAISE);
   });
});

describe('Pandesal goal line', () => {
   const goal = { kind: 'loan', amount: 5, from: '2026-12-21', due: '2026-12-30', now: false, daysLeft: 3 } as const;
   it('says when, not how much: the old rule, the +$1 rule, the last days and the next loan', () => {
      const growth = previewMonthGrowth('1', LOAN);
      expect(goalLine(goal, 'en', null, true)).toEqual({ line: 'Repay from Dec 21 to grow your limit', when: 'in 3 days' });
      expect(goalLine(goal, 'en', growth, true)?.line).toBe('Repay from Dec 21 to grow your limit');
      expect(goalLine({ ...goal, now: true }, 'en', growth, true)).toEqual({ line: 'Repay by Dec 30 to grow your limit', when: null });
      expect(goalLine({ kind: 'next', amount: 5 }, 'en', null, true)?.line).toBe('Your next loan: repay in the second half to grow your limit');
      for (const lang of ['en', 'fil'] as const) {
         expect(goalLine(goal, lang, growth, true)?.line).not.toMatch(/\$/);
         expect(goalLine({ kind: 'next', amount: 5 }, lang, null, true)?.line).not.toMatch(/\$/);
      }
   });
   it('still says nothing when the server has no raise for this loan', () => {
      const growth = previewMonthGrowth('1', LOAN)!;
      const none = { ...growth, openLoan: { ...growth.openLoan!, fullAmount: 0 } } as LimitGrowth;
      expect(goalLine(goal, 'en', none, true)).toBeNull();
   });
   it('off: as before', () => {
      expect(goalLine(goal, 'en', null, false)?.line).toMatch(/for a sure \+\$5$/);
   });
});

describe('Repay page chip (tier rule)', () => {
   it('"Next loan: $16" becomes "Paying now grows your limit"; still nothing when paying now adds nothing', () => {
      const full = getTierOffer({ limit: 15, ceiling: 25, budget: 3, budgetLeft: 3, step: 1, phase: 'full' });
      expect(tierNextLoanLine(15, full, 'en', false)).toBe('Next loan: $16');
      expect(tierNextLoanLine(15, full, 'en', true)).toBe('Paying now grows your limit');
      expect(tierNextLoanLine(15, full, 'fil', true)).not.toMatch(/\$/);
      const early = getTierOffer({ limit: 15, ceiling: 25, budget: 3, budgetLeft: 3, step: 1, phase: 'early' });
      expect(tierNextLoanLine(15, early, 'en', true)).toBeNull();
   });
});

describe('dashboard next-loan card', () => {
   const DAY = 86_400_000;
   const NOW = Date.parse('2026-12-10T02:00:00Z');
   const due = (): DashboardV2Due =>
      ({
         id: LOAN,
         amount: 16.5,
         daysRemaining: 20,
         deadline: new Date(NOW + 20 * DAY).toISOString(),
         rewardFrom: new Date(NOW + 5 * DAY).toISOString(),
         fundedAt: new Date(NOW - 10 * DAY).toISOString(),
         principal: 15,
         zone: 'Asia/Manila',
         lenderName: 'a moo-lender',
         isOverdue: false
      }) as DashboardV2Due;
   const LADDER = { mode: 'budget', prior: 'step', budget: 3, budgetLeft: 3, step: 1, prizes: [1], earlyDays: 7 } as const;
   const card = (growth: LimitGrowth | null) =>
      renderToStaticMarkup(createElement(NextLoanCard, { dues: [due()], limit: 15, nextLimit: 16, ceiling: 25, ladder: LADDER, now: NOW, growth }));

   it('on: the big number is the limit they have, the chip says it can grow, the strip and advice have no dollars', () => {
      setCardSwitches(SHOWN);
      const shown = card(previewMonthGrowth('1', LOAN));
      expect(shown).toContain('$18');
      expect(shown).toContain('Now: +$1');
      setCardSwitches(ON);
      const hidden = card(previewMonthGrowth('1', LOAN));
      expect(hidden).not.toContain('$18');
      expect(hidden).toContain('$15');
      expect(hidden).toContain('Can grow');
      expect(hidden).toContain('Now: grows');
      expect(hidden).toMatch(/From [A-Z][a-z]{2} \d+: grows more/);
      expect(hidden).not.toMatch(/\+\$\d/);
      expect(hidden).not.toContain('↑ from $');
   });
   it('on, without the +$1 rule: no next number either', () => {
      setCardSwitches(SHOWN);
      expect(card(null)).toContain('↑ from $15');
      setCardSwitches(ON);
      const hidden = card(null);
      expect(hidden).not.toContain('↑ from $');
      expect(hidden).toContain('Can grow');
      expect(hidden).not.toMatch(/\+\$\d/);
   });
});
