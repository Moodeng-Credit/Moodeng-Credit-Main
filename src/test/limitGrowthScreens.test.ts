import { createElement } from 'react';

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';

import { growthOn } from '@/hooks/useLimitGrowth';

import type { RepayStreak } from '@/lib/friendReferrals';
import { growthPaced, hideWaitingRaise, type LimitGrowth, parseLimitGrowth } from '@/lib/limitGrowth';
import { previewMonthGrowth, previewPaidGrowth, previewRepayGrowth } from '@/lib/limitGrowthPreview';
import type { Loan } from '@/types/loanTypes';
import { PLUS_ONE_SPIN_COPY, plusOneSpinView } from '@/views/dashboard-v2/components/LimitSpinPrompt';
import { getMonthBarView, MONTH_BAR_COPY, showMonthBar } from '@/views/dashboard-v2/components/MonthGrowthBar';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { getFastRepayNotice, growthChoiceFor } from '@/views/dashboard-v2/fastRepayNotice';
import type { LadderRuleView } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';
import { goalLine } from '@/views/pandesal/TodayCard';
import { TODAY_STRINGS } from '@/views/pandesal/todayStrings';
import { getLimitStreakView, PAID_CAROUSEL_COPY, paidCarouselSlides, paidSpinKind } from '@/views/repay/PaidCarousel';
import { getPaidGrowthView, PAID_GROWTH_COPY, paidGrowthActive, PaidThanks, paidThanksOnly } from '@/views/repay/PaidGrowthCard';
import { getRepayGrowthView, REPAY_GROWTH_COPY, repayGrowthActive } from '@/views/repay/RepayGrowthChoice';

// "+$1 per on-time repayment" (spec design-plus-one): the new screens' pure parts, and the hard rule that with
// the rule off (null, on:false) every screen is exactly as before. Sample numbers only, no real borrower.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));

const LOAN = 'loan-1';
const OFF = parseLimitGrowth({ on: false });
const repay = (param: string, over: { paysInFull?: boolean; loanId?: string; locale?: string; growth?: LimitGrowth | null } = {}) =>
   getRepayGrowthView({
      growth: over.growth !== undefined ? over.growth : previewRepayGrowth(param, LOAN),
      paysInFull: over.paysInFull ?? true,
      loanId: over.loanId ?? LOAN,
      locale: over.locale ?? 'en'
   });
const paid = (param: string, lang = 'en') => {
   const p = previewPaidGrowth(param)!;
   return getPaidGrowthView({ growth: p.growth, paid: p.repayGrowth, flags: p.levelUp, locale: lang });
};

describe('§0 gate: off = null', () => {
   it('only on:true turns the screens on', () => {
      expect(growthOn(null)).toBe(false);
      expect(growthOn(undefined)).toBe(false);
      expect(growthOn(OFF)).toBe(false);
      expect(growthOn(parseLimitGrowth('garbage'))).toBe(false);
      expect(growthOn(previewRepayGrowth('early', LOAN))).toBe(true);
   });
   it('every pure view answers null when off', () => {
      for (const growth of [null, OFF]) {
         expect(repay('early', { growth })).toBeNull();
         expect(repayGrowthActive(growth, true, LOAN)).toBe(false);
         expect(getPaidGrowthView({ growth, paid: { amount: 1, noneReason: null }, locale: 'en' })).toBeNull();
         expect(paidGrowthActive(growth, { amount: 1, noneReason: null })).toBe(false);
         expect(showMonthBar(growth)).toBe(false);
         expect(getLimitStreakView(growth)).toBeNull();
         expect(growthChoiceFor(growth, LOAN)).toBeNull();
      }
      expect(plusOneSpinView({ on: false, tier: 2, slices: [1, 2, 1, 2], amount: 1, bonus: 0, lost: false })).toBeNull();
   });
   it('unknown preview params = the screen as today', () => {
      expect(previewRepayGrowth(null, LOAN)).toBeNull();
      expect(previewRepayGrowth('nope', LOAN)).toBeNull();
      expect(previewPaidGrowth(null)).toBeNull();
      expect(previewMonthGrowth('2')).toBeNull();
   });
});

describe('§1 Repay card states', () => {
   it('1a early: pay today vs pay from the 2nd half', () => {
      expect(repay('early')).toEqual({
         kind: 'choice',
         title: 'Your limit grows when you pay',
         today: { when: 'Pay today', result: '+$1' },
         best: { when: 'Pay from Dec 21', result: '+$2' }
      });
   });
   it('1b early with a spin', () => {
      const view = repay('spin');
      expect(view?.kind === 'choice' && view.today.result).toBe('+$1 and a spin 🎡');
   });
   it('1c early when waiting adds nothing more: one chip with the new limit', () => {
      expect(repay('same')).toEqual({ kind: 'chip', state: 'now', text: '🎁 Pay today: limit +$1 → $16' });
   });
   it('1d full window', () => {
      expect(repay('full')).toEqual({ kind: 'chip', state: 'full', text: '🎁 Pay today: limit +$2 → $17' });
   });
   it('1e month used: nothing about the limit or when it grows again, just let them pay', () => {
      expect(repay('used')).toBeNull();
      expect(repay('used', { locale: 'fil' })).toBeNull();
      // The card still takes the old chip's place ("pay now: your limit grows" would be untrue).
      expect(repayGrowthActive(previewRepayGrowth('used', LOAN), true, LOAN)).toBe(true);
   });
   it('1f at top: note and the income link', () => {
      const view = repay('top');
      expect(view?.kind).toBe('note');
      expect(view?.kind === 'note' && view.link?.href).toBe('/documents');
      expect(view?.text).toBe("You're at your top limit, $25.");
   });
   it('1g grace and 1h late (late goes by phase, though amounts are reported)', () => {
      expect(repay('grace')).toEqual({ kind: 'chip', state: 'grace', text: 'Pay by Dec 23: limit +$1' });
      expect(repay('late')).toBeNull();
   });
   it('1i not a full-limit loan', () => {
      expect(repay('notfull')).toEqual({ kind: 'chip', state: 'not_full', text: '🎁 Borrow again right after' });
   });
   it('paced below the stored limit: no "→ $N" and no at-top note', () => {
      const paced = parseLimitGrowth({ ...rawOf('full'), usable_limit: 10 });
      expect(growthPaced(paced)).toBe(true);
      expect(repay('full', { growth: paced })).toEqual({ kind: 'chip', state: 'full', text: '🎁 Pay today: limit +$2' });
      const pacedTop = parseLimitGrowth({ ...rawOf('top'), usable_limit: 10 });
      expect(repay('top', { growth: pacedTop })).toBeNull();
   });
   it('another loan picked, or a part payment: nothing new', () => {
      expect(repay('early', { loanId: 'loan-2' })).toBeNull();
      expect(repay('early', { paysInFull: false })).toBeNull();
   });
   it('Filipino words come from the FIL table', () => {
      expect(repay('full', { locale: 'fil' })).toEqual({ kind: 'chip', state: 'full', text: '🎁 Magbayad ngayon: limit +$2 → $17' });
   });
});

describe('§2.1 paid screen card', () => {
   it('+$1, the full step, grace, spin', () => {
      expect(paid('one')).toMatchObject({ kind: 'earned', state: 'plus_one', headline: 'You earned a limit increase', bar: true });
      expect(paid('full')).toMatchObject({ kind: 'earned', state: 'full', headline: 'You earned a limit increase' });
      expect(paid('grace')).toMatchObject({ kind: 'earned', state: 'grace', headline: 'A little late, but you earned a limit increase' });
      expect(paid('spin')).toEqual({ kind: 'spin', headline: 'You earned a spin 🎡' });
   });
   it('month used, at top, late', () => {
      expect(paid('used')).toEqual({ kind: 'month_used', headline: 'Paid on time. Thank you! 🦛' });
      expect(paid('top')).toMatchObject({ kind: 'at_top', headline: "You're at your top limit, $25", link: { href: '/documents' } });
      expect(paid('late')?.kind).toBe('late');
   });
   it('no growth answer from the server (old edge function) = no card', () => {
      const p = previewPaidGrowth('one')!;
      expect(getPaidGrowthView({ growth: p.growth, paid: null, locale: 'en' })).toBeNull();
   });
});

describe('found paid (auto-pay, another device), month used up', () => {
   const used = previewMonthGrowth('3');
   it('only when the month is used up, the server said nothing about this repayment, and no raise waits', () => {
      expect(paidThanksOnly(used, null)).toBe(true);
      expect(paidThanksOnly(used, previewPaidGrowth('used')!.repayGrowth)).toBe(false);
      expect(paidThanksOnly(hideWaitingRaise(used!, true), null)).toBe(false);
      expect(paidThanksOnly(previewMonthGrowth('1'), null)).toBe(false);
      expect(paidThanksOnly(OFF, null)).toBe(false);
      expect(paidThanksOnly(null, null)).toBe(false);
   });
   it('thanks them, says what they can borrow again, and nothing about the limit', () => {
      const html = renderToStaticMarkup(createElement(PaidThanks, { locale: 'en', borrowAgain: 25 }));
      expect(html).toContain('Thank you!');
      expect(html).toContain('You can borrow $25 again.');
      expect(html).not.toMatch(/limit|month|on time/i);
      expect(renderToStaticMarkup(createElement(PaidThanks, { locale: 'fil', borrowAgain: null }))).not.toContain('$');
   });
});

describe('§2.3 paid carousel', () => {
   it('the every-3rd streak: dots, then the done line', () => {
      const two = getLimitStreakView(previewPaidGrowth('one')!.growth);
      expect(two).toMatchObject({ title: 'On time: 2 of 3', line: '1 more on time: +$1 extra', done: false, prize: '+$1' });
      expect(two?.dots.map((d) => d.done)).toEqual([true, true, false]);
      const done = getLimitStreakView(previewPaidGrowth('full')!.growth);
      expect(done).toMatchObject({ title: '3 on time: you earned extra 🎉', line: null, done: true });
      expect(done?.dots.every((d) => d.done)).toBe(true);
   });
   it('slides only when they have something; spin label goes plain when nothing is left', () => {
      expect(paidCarouselSlides({ limitStreak: true, pandesalStreak: false, spin: 'limit' })).toEqual(['limitStreak', 'spin']);
      expect(paidCarouselSlides({ limitStreak: false, pandesalStreak: false, spin: null })).toEqual([]);
      expect(paidSpinKind('limit', 0)).toBe('plain');
      expect(paidSpinKind('limit', 2)).toBe('limit');
      expect(paidSpinKind(null, 2)).toBeNull();
   });
});

describe('§2.2 early-spin wheel', () => {
   it('the server slices, the floor title, the tier-2 line', () => {
      const view = plusOneSpinView({ on: true, tier: 2, slices: [2, 1, 1, 1, 2, 1, 1, 1], amount: 1, bonus: 0, lost: false });
      expect(view?.sliceValues).toEqual([2, 1, 1, 1, 2, 1, 1, 1]);
      expect(view?.plusOne).toEqual({ line: '+$1 for sure. Maybe +$2.', floorTitle: '+$1 for you', noWheel: false });
      const won2 = plusOneSpinView({ on: true, tier: 3, slices: [2, 1, 1, 1], amount: 2, bonus: 0, lost: false });
      expect(won2?.plusOne).toEqual({ line: null, floorTitle: null, noWheel: false });
      expect(plusOneSpinView({ on: true, tier: 2, slices: null, amount: 1, bonus: 0, lost: false })?.plusOne.noWheel).toBe(true);
   });
});

describe('§3 month bar', () => {
   it('nothing used, some used, all used', () => {
      expect(getMonthBarView({ budget: 3, used: 0, resetsAt: null })).toEqual({
         left: 'This month: grow up to $3',
         right: null,
         segments: 3,
         filled: 0
      });
      expect(getMonthBarView({ budget: 3, used: 1, resetsAt: '2027-01-05T10:00:00+08:00' })).toEqual({
         left: 'This month: $1 of $3 used',
         right: 'resets Jan 5',
         segments: 3,
         filled: 1
      });
      expect(getMonthBarView({ budget: 3, used: 3, resetsAt: '2027-01-05T10:00:00+08:00' })?.right).toBe('grows again Jan 5');
      expect(getMonthBarView({ budget: 0, used: 0, resetsAt: null })).toBeNull();
   });
   it('only under their top', () => {
      expect(showMonthBar(previewMonthGrowth('1'))).toBe(true);
      expect(showMonthBar(previewPaidGrowth('top')!.growth)).toBe(false);
   });
   it('the Today goal: the server amount, no "sure", when on; as before when off', () => {
      const goal = {
         kind: 'loan',
         amount: 5,
         from: '2026-12-21T00:00:00+08:00',
         due: '2026-12-30T00:00:00+08:00',
         now: false,
         daysLeft: 3
      } as const;
      const before = goalLine(goal, 'en');
      expect(before?.line).toMatch(/for a sure \+\$5$/);
      expect(goalLine(goal, 'en', null)).toEqual(before);
      expect(goalLine(goal, 'en', OFF)).toEqual(before);
      // The month is used up: no goal about the limit, for this loan or the next one.
      expect(goalLine(goal, 'en', previewMonthGrowth('3', LOAN))).toBeNull();
      expect(goalLine({ kind: 'next', amount: 1 }, 'en', previewMonthGrowth('3'))).toBeNull();
      expect(goalLine({ kind: 'next', amount: 1 }, 'en', previewMonthGrowth('1'))).not.toBeNull();
      const on = goalLine(goal, 'en', previewMonthGrowth('1', LOAN));
      expect(on?.line).toMatch(/^Repay from .+ for \+\$2$/);
      expect(on?.line).not.toMatch(/sure/);
      expect(goalLine({ ...goal, now: true }, 'fil', previewMonthGrowth('1', LOAN))?.line).not.toMatch(/siguradong/);
   });
});

// --- off = unchanged, rendered ---------------------------------------------------------------------------------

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
const card = (growth?: LimitGrowth | null, ladder: LadderRuleView = LADDER, over: Partial<DashboardV2Due> = {}) => {
   locale.current = 'en';
   const props = { dues: [{ ...due(), ...over }], limit: 15, nextLimit: 16, ceiling: 25, ladder, now: NOW };
   return renderToStaticMarkup(createElement(NextLoanCard, growth === undefined ? props : { ...props, growth }));
};

describe('off = exactly as today (rendered)', () => {
   it('NextLoanCard: null and on:false render the same markup as no prop', () => {
      const today = card();
      expect(card(null)).toBe(today);
      expect(card(OFF)).toBe(today);
   });
   it('NextLoanCard on: the server number and the month bar', () => {
      const html = card(previewMonthGrowth('1', LOAN));
      expect(html).toContain('$18');
      expect(html).toContain('This month: $1 of $3 used');
   });
   it('NextLoanCard while a raise waits to be claimed: no month bar, no total that counts it', () => {
      const html = card(hideWaitingRaise(previewMonthGrowth('1', LOAN)!, true));
      expect(html).not.toMatch(/This month|of \$3|\$18/);
      // Their limit now ($15) and one step of theirs: what the next loan adds, nothing about the raise that waits.
      expect(html).toContain('$16');
      expect(html).toContain('Now: +$1');
   });
   it('NextLoanCard, month used up, a loan out: what to pay and by when, nothing about the limit', () => {
      const month = previewMonthGrowth('3', LOAN)!;
      const full = { ...month, openLoan: { ...month.openLoan!, phase: 'full' } as NonNullable<LimitGrowth['openLoan']> };
      const onRule = { fundedAt: new Date(NOW - 2 * DAY).toISOString() };
      // A loan from before the switch (the old +$10 rule), one on their rule since, a raise waiting.
      for (const html of [
         card(month),
         card(full),
         card(month, { ...LADDER, budgetLeft: 0 }, onRule),
         card(hideWaitingRaise(month, true), { ...LADDER, budgetLeft: 0 }, onRule),
         card(null, { ...LADDER, budgetLeft: 0 }, onRule)
      ]) {
         expect(html).toContain('Pay by');
         expect(html).toContain('next-loan-dates');
         expect(html).not.toMatch(/next loan<|Stays the same|limit|this month|again|best days|Best days|next-loan-chip|next-loan-advice|\$1[58]</);
      }
   });
   it('NextLoanCard: the "Now / From" strip only in the early days with more to come (never +$0, never in grace/late)', () => {
      expect(card(previewMonthGrowth('1', LOAN))).toContain('Now: +$1');
      expect(card(previewMonthGrowth('3', LOAN))).not.toMatch(/Now: \+\$|\+\$0/);
      for (const phase of ['full', 'grace', 'late']) {
         const g = previewMonthGrowth('1', LOAN)!;
         expect(card({ ...g, openLoan: { ...g.openLoan!, phase } as NonNullable<LimitGrowth['openLoan']> })).not.toContain('Now: +$');
      }
   });
   it('fast-repay notice: growth null / off = the same answer as before', () => {
      const HOUR = 3_600_000;
      const loan = {
         id: LOAN,
         loanAmount: 15,
         totalRepaymentAmount: 16.5,
         repaidAmount: 0,
         loanStatus: 'Lent',
         dueTimezone: 'Asia/Manila',
         fundedAt: new Date(NOW - 3 * HOUR).toISOString(),
         dueDate: new Date(NOW + 30 * DAY).toISOString()
      } as Loan;
      const streak: RepayStreak = { current: 0, best: 0, nextStep: 1, toGo: 1, nextPhp: 50 };
      const args = { loans: [loan], now: NOW, currentLimit: 15, isVerified: true, joinedAt: '2026-11-20T00:00:00Z', streak, locale: 'en' };
      const before = getFastRepayNotice(args);
      expect(getFastRepayNotice({ ...args, growth: null })).toEqual(before);
      expect(getFastRepayNotice({ ...args, growth: OFF })).toEqual(before);
      expect(before).not.toHaveProperty('choice');
   });
});

// --- copy tables ----------------------------------------------------------------------------------------------

const BANNED = /\b(wallet|tier|score|bet|gamble|gambling|notch|budget)\b/i;
const flatten = (table: Record<string, unknown>): string[] =>
   Object.values(table).map((v) => (typeof v === 'function' ? String((v as (...a: number[]) => string)(1, 3)) : String(v)));

describe('copy tables', () => {
   const tables: [string, { en: Record<string, unknown>; fil: Record<string, unknown> }][] = [
      ['REPAY_GROWTH_COPY', REPAY_GROWTH_COPY],
      ['PAID_GROWTH_COPY', PAID_GROWTH_COPY],
      ['PAID_CAROUSEL_COPY', PAID_CAROUSEL_COPY],
      ['MONTH_BAR_COPY', MONTH_BAR_COPY],
      ['PLUS_ONE_SPIN_COPY', PLUS_ONE_SPIN_COPY]
   ];
   it.each(tables)('%s has the same keys in EN and FIL, and no banned words', (_name, table) => {
      expect(Object.keys(table.fil).sort()).toEqual(Object.keys(table.en).sort());
      for (const line of [...flatten(table.en), ...flatten(table.fil)]) expect(line).not.toMatch(BANNED);
   });
   it('the Today goal keys have both languages and no "sure"', () => {
      for (const key of ['goalLoanGrow', 'goalNowGrow'] as const) {
         expect(TODAY_STRINGS[key].en).not.toMatch(/sure/);
         expect(TODAY_STRINGS[key].fil).not.toMatch(/siguradong/);
      }
   });
   it('every new FIL line carries the native-speaker check', () => {
      const files = [
         'src/views/repay/RepayGrowthChoice.tsx',
         'src/views/repay/PaidGrowthCard.tsx',
         'src/views/repay/PaidCarousel.tsx',
         'src/views/dashboard-v2/components/MonthGrowthBar.tsx'
      ];
      for (const file of files) {
         const lines = readFileSync(resolve(__dirname, '../..', file), 'utf8').split('\n');
         const start = lines.findIndex((l) => /^\s+fil: \{$/.test(l));
         expect(start).toBeGreaterThan(-1);
         for (let i = start + 1; i < lines.length && !/^\s+\}/.test(lines[i]); i += 1) {
            if (/^\s+\w+: /.test(lines[i])) expect(lines[i - 1], `${file}:${i + 1}`).toMatch(/NEEDS A NATIVE SPEAKER CHECK \(2026-12-\d\d\)/);
         }
      }
   });
});

/** The raw sample a preview param stands for (to bend one field). */
function rawOf(param: 'full' | 'top') {
   const g = previewRepayGrowth(param, LOAN)!;
   const o = g.openLoan!;
   return {
      on: true,
      tier: g.tier,
      budget: g.budget,
      used: g.used,
      left: g.left,
      resets_at: g.resetsAt,
      limit: g.limit,
      usable_limit: g.usableLimit,
      ceiling: g.ceiling,
      spin_slices: g.spinSlices,
      streak: g.streak,
      open_loan: {
         loan_id: o.loanId,
         phase: o.phase,
         early_amount: o.earlyAmount,
         early_spin: o.earlySpin,
         full_amount: o.fullAmount,
         full_from: o.fullFrom,
         grace_amount: o.graceAmount,
         grace_until: o.graceUntil,
         none_reason: o.noneReason,
         due_date: o.dueDate,
         zone: o.zone
      }
   };
}
