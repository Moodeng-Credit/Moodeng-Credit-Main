import { createElement, type FunctionComponent } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import { CARD_SWITCHES_OFF, setCardSwitches } from '@/lib/cardSwitches';
import { PAID_GROW_PREVIEWS, previewMonthGrowth, previewPaidGrowth, previewRepayGrowth, REPAY_GROW_PREVIEWS } from '@/lib/limitGrowthPreview';
import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { UpcomingDuesSection } from '@/views/dashboard-v2/components/DashboardV2Sections';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { getSpinOffer, growsNowLine, spinNextLoanLine } from '@/views/dashboard-v2/limitSpinDisplay';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { getLimitStreakView } from '@/views/repay/PaidCarousel';
import { getPaidGrowthView } from '@/views/repay/PaidGrowthCard';
import { getRepayGrowthView } from '@/views/repay/RepayGrowthChoice';

// George, 2026-12-17 ("Yes, hide those"): before a repayment no screen says by how many dollars the limit will grow.
// This goes over every growth rule, every moment of a loan and both languages with the app's default (amounts
// hidden), and fails on any dollar amount that is not one the borrower already has. Most open loans are on the older
// rules, so those matter as much as the "+$1" one. Made-up loans.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));

beforeEach(() => setCardSwitches(CARD_SWITCHES_OFF));

const DAY = 86_400_000;
const LIMIT = 15;
const NEXT = 27;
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

const BUDGET = { mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
const RULES = {
   step: { ladder: null, now: LADDER5_FROM - 60 * DAY },
   spin: { ladder: { mode: 'step', prior: 'spin', budget: null, budgetLeft: null }, now: INCOME_LADDER_FROM + 6 * DAY },
   budget: { ladder: BUDGET, now: LADDER5_FROM + 40 * DAY },
   usedUp: { ladder: { ...BUDGET, budgetLeft: 0 }, now: LADDER5_FROM + 40 * DAY }
} as const;
const MOMENTS = {
   'just funded': [28, 2, LIMIT],
   early: [26, 4, LIMIT],
   'after day 7': [20, 10, LIMIT],
   best: [10, 20, LIMIT],
   late: [-2, 32, LIMIT],
   'less than the limit': [10, 20, 10],
   'no loan': null
} as const;

describe('"Your next loan": every rule, every moment', () => {
   for (const lang of ['en', 'fil']) {
      for (const [rule, { ladder, now: ruleNow }] of Object.entries(RULES)) {
         for (const [moment, loan] of Object.entries(MOMENTS)) {
            it(`${rule}, ${moment} (${lang})`, () => {
               locale.current = lang;
               // A spin loan is one funded in the first spin ladder's days, whatever moment it is in now.
               const now = rule === 'spin' && loan ? INCOME_LADDER_FROM + (2 + loan[1]) * DAY : ruleNow;
               const dues = loan ? [due(now, loan[0], loan[1], loan[2])] : [];
               for (const month of [null, '0', '1', '3']) {
                  const text = words(
                     renderToStaticMarkup(
                        createElement(NextLoanCard, {
                           dues,
                           limit: LIMIT,
                           nextLimit: NEXT,
                           ceiling: 35,
                           ladder: ladder as Parameters<typeof NextLoanCard>[0]['ladder'],
                           now,
                           growth: month === null ? null : previewMonthGrowth(month, 'loan-1')
                        })
                     )
                  );
                  // Month used up with a loan out: only what to pay (no limit on the card at all).
                  const payOnly = Boolean(loan) && (month === '3' || (rule === 'usedUp' && loan?.[2] === LIMIT));
                  if (payOnly) expect(text).not.toMatch(/limit|Stays the same|Pareho pa rin/i);
                  else if (!(rule === 'usedUp' && loan)) expect(text).toContain(`$${LIMIT}`);
                  // The spin rule really is the one on screen.
                  if (rule === 'spin' && month === null && moment === 'best') expect(text).toMatch(/Pay now and spin 🎡|mag-spin 🎡/);
                  expectNoRaise(text, `${rule} ${moment} month=${month}`);
               }
            });
         }
      }
   }
   it('the sweep is not empty: with the amounts shown, the same cards do name a raise', () => {
      locale.current = 'en';
      setCardSwitches({ ...CARD_SWITCHES_OFF, raiseAmountHidden: false });
      for (const [rule, { ladder, now }] of Object.entries(RULES)) {
         if (rule === 'usedUp') continue;
         const text = words(
            renderToStaticMarkup(
               createElement(NextLoanCard, {
                  dues: [due(now, 10, rule === 'spin' ? 5 : 20, LIMIT)],
                  limit: LIMIT,
                  nextLimit: NEXT,
                  ceiling: 35,
                  ladder: ladder as Parameters<typeof NextLoanCard>[0]['ladder'],
                  now
               })
            )
         );
         expect(() => expectNoRaise(text, rule), `${rule}: ${text}`).toThrow();
      }
   });
});

describe('the rest of the dashboard', () => {
   const page = (element: ReturnType<typeof createElement>) => words(renderToStaticMarkup(createElement(MemoryRouter, null, element)));
   it('the header: the limit they have, called "Limit"', () => {
      locale.current = 'en';
      const model = { ...SAMPLE_STATES.verified, creditLimit: LIMIT, creditInUse: 0 };
      const hero = () => page(createElement(DashboardV2Hero as unknown as FunctionComponent<Record<string, unknown>>, { model, showRealAvatar: false, nextLimit: NEXT }));
      expect(hero()).not.toContain('Next loan');
      expectNoRaise(hero(), 'hero');
      setCardSwitches({ ...CARD_SWITCHES_OFF, raiseAmountHidden: false });
      expect(hero()).toContain(`$${NEXT}`);
   });
   it("while the ladder answer is not here (staging's card): the facts only", () => {
      locale.current = 'en';
      for (const lowIncome of [true, false]) {
         const text = page(
            createElement(UpcomingDuesSection, {
               model: { ...SAMPLE_STATES.verified, dues: [] },
               limit: LIMIT,
               nextLimit: NEXT,
               staging: { lowIncome }
            })
         );
         expect(text).toContain(`$${LIMIT}`);
         expectNoRaise(text, `staging lowIncome=${lowIncome}`);
      }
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
