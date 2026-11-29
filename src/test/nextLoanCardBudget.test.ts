import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { budgetWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';

// "Your next loan" and the wheel, rendered for real (the helpers have their own tests in
// limitSpinDisplay.test.ts): what a borrower on a monthly budget actually reads. Made-up loans.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));

const DAY = 86_400_000;
const TODAY = LADDER5_FROM + 40 * DAY;
const due = (daysToDue: number, daysSinceFunded: number, principal: number, now = TODAY): DashboardV2Due =>
   ({
      id: 'loan-1',
      amount: principal * 1.1,
      daysRemaining: daysToDue,
      deadline: new Date(now + daysToDue * DAY).toISOString(),
      rewardFrom: new Date(now - daysSinceFunded * DAY + ((daysToDue + daysSinceFunded) * DAY) / 2).toISOString(),
      fundedAt: new Date(now - daysSinceFunded * DAY).toISOString(),
      principal,
      zone: 'Asia/Manila',
      lenderName: 'a moo-lender',
      isOverdue: false
   }) as DashboardV2Due;
const BUDGET5 = { mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5 } as const;
const card = (props: Partial<Parameters<typeof NextLoanCard>[0]>, lang = 'en') => {
   locale.current = lang;
   const html = renderToStaticMarkup(
      createElement(NextLoanCard, { dues: [], limit: 15, nextLimit: 15, ceiling: 35, ladder: BUDGET5, now: TODAY, ...props })
   );
   // The visible words only.
   return html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
};

describe('"Your next loan" for a borrower on a monthly budget', () => {
   it('before the 2nd half: the small spin, and the day the full raise starts', () => {
      const text = card({ dues: [due(26, 4, 15)] });
      expect(text).toContain('$16');
      expect(text).toContain('Spin: +$1 or +$2');
      expect(text).toMatch(/Pay any time\. Pay from [A-Z][a-z]{2} \d+ for the full \+\$5\./);
      expect(text).toContain('Small raise');
      expect(text).toContain('Full raise');
      expect(text).toContain('Pay by');
      expect(text).not.toMatch(/2nd half|Limit stays|keeps your limit|Shark|wallet|\+\$10/i);
   });
   it('in the 2nd half: the whole month, as one number', () => {
      const text = card({ dues: [due(10, 20, 15)] });
      expect(text).toContain('$20');
      expect(text).toContain('Pay now: +$5 this month');
      expect(text).toContain('Pay now for +$5 this month.');
      expect(text).not.toContain('$20+');
   });
   it('in Filipino', () => {
      const text = card({ dues: [due(26, 4, 15)] }, 'fil');
      expect(text).toContain('Spin: +$1 o +$2');
      expect(text).toMatch(/Puwede kang magbayad anumang oras\. Magbayad mula [A-Z][a-z]{2} \d+ para sa buong \+\$5\./);
      expect(text).toContain('Maliit na taas');
      expect(text).toContain('Buong taas');
      expect(card({ dues: [due(10, 20, 15)] }, 'fil')).toContain('Magbayad na: +$5 ngayong buwan');
   });
   it('the $2 budget from a $10 limit: its own numbers only', () => {
      const ladder = { mode: 'budget', prior: 'step', budget: 2, budgetLeft: 2 } as const;
      const early = card({ dues: [due(26, 4, 10)], limit: 10, nextLimit: 10, ceiling: 25, ladder });
      expect(early).toContain('$11');
      expect(early).toContain('Spin: +$1');
      expect(early).toMatch(/for the full \+\$2\./);
      expect(early).not.toMatch(/\+\$5|\$15|\$35/);
      const late = card({ dues: [due(10, 20, 10)], limit: 10, nextLimit: 10, ceiling: 25, ladder });
      expect(late).toContain('$12');
      expect(late).toContain('Pay now: +$2 this month');
   });
   it("this month's growth is used up: the limit they have, no promise, and one plain line", () => {
      const text = card({ dues: [due(26, 4, 20)], limit: 20, nextLimit: 20, ladder: { ...BUDGET5, budgetLeft: 0 } });
      expect(text).toContain('$20');
      expect(text).toContain('Stays the same');
      expect(text).toContain('Your limit already grew this month. Keep paying on time.');
      expect(text).not.toMatch(/Spin|\+\$|Pay from|top limit/);
      const none = card({ dues: [], limit: 20, nextLimit: 20, ladder: { ...BUDGET5, budgetLeft: 0 } });
      expect(none).toContain('Your limit already grew this month. Keep paying on time.');
      expect(none).not.toMatch(/top limit|\+\$/);
   });
   it('what is left of the month is not known: no number is promised anywhere', () => {
      const text = card({ dues: [due(26, 4, 15)], ladder: { ...BUDGET5, budgetLeft: null } });
      expect(text).toContain('Spin to grow your limit');
      expect(text).toMatch(/Pay any time\. Best from [A-Z][a-z]{2} \d+\./);
      // ("$16.50" is the amount to pay back, not a limit.)
      expect(text).toContain('Amount $16.50');
      expect(text.replace('Amount $16.50', '')).not.toMatch(/\+\$\d|\$16|\$20/);
   });
   it('no loan out: three plain steps, the next number only when it is known', () => {
      const text = card({});
      expect(text).toContain('Borrow your full $15');
      expect(text).toContain('Pay it back any time');
      expect(text).toContain('Your limit grows: $16+');
      expect(text).not.toMatch(/2nd half|spin 🎡/);
      const unknown = card({ ladder: { ...BUDGET5, budgetLeft: null } });
      expect(unknown).toContain('Your limit grows');
      expect(unknown).not.toMatch(/Your limit grows: \$/);
   });
   it('a loan smaller than their limit: no growth is promised for it', () => {
      const text = card({ dues: [due(26, 4, 10)] });
      expect(text).toContain('Borrow your full $15 next time to grow your limit.');
      expect(text).not.toMatch(/Spin:|Pay from/);
   });
   it('the ceiling has not loaded: facts only, whatever the rule turns out to be', () => {
      const text = card({ dues: [due(26, 4, 15)], rulesKnown: false });
      expect(text).toContain('$15');
      expect(text).toContain('Pay by');
      expect(text).not.toMatch(/Spin|\+\$|any time|2nd half|Stays|Small raise|Best days/i);
   });
   it('at their top: nothing to promise', () => {
      const text = card({ dues: [due(10, 20, 35)], limit: 35, nextLimit: 35, atCeiling: true });
      expect(text).not.toMatch(/Spin:|\+\$\d|Pay now: /);
   });
});

describe('"Your next loan" for the other rules is unchanged', () => {
   it('+$10 steps: the 2nd-half wording, no spin', () => {
      const text = card({ dues: [due(26, 4, 15)], nextLimit: 25, ceiling: 45, ladder: { mode: 'step', prior: 'step' } });
      expect(text).toContain('$25');
      expect(text).toContain('↑ from $15');
      expect(text).toContain('Pay between');
      expect(text).toMatch(/keeps your limit at \$15/);
      expect(text).not.toMatch(/Spin|any time\. Pay from|Small raise/);
   });
   it('no rule passed at all (ladder null): the +$10 wording, never a spin', () => {
      const text = card({ dues: [due(26, 4, 15)], nextLimit: 25, ceiling: 35, ladder: null });
      expect(text).toContain('Pay between');
      expect(text).not.toMatch(/Spin/);
   });
   it('a loan funded on the first spin ladder (before the switch): the first spin wording, as before', () => {
      const then = INCOME_LADDER_FROM + 5 * DAY;
      const text = card({
         dues: [due(29.9, 0.1, 15, then)],
         nextLimit: 17,
         ceiling: 35,
         ladder: { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5 },
         now: then
      });
      expect(text).toContain('Spin: +$2 to +$5');
      expect(text).toMatch(/Pay anytime\. Your spin unlocks/);
      expect(text).not.toMatch(/this month|Small raise/);
   });
   it('the same borrower, a loan funded after the switch: the monthly budget wording', () => {
      const text = card({ dues: [due(26, 4, 15)], ladder: { mode: 'budget', prior: 'spin', budget: 5, budgetLeft: 5 } });
      expect(text).toContain('Spin: +$1 or +$2');
      expect(text).not.toContain('+$2 to +$5');
   });
});

describe('the wheel with the monthly-budget slices', () => {
   const wheel = (budget: number) =>
      renderToStaticMarkup(
         createElement(LimitSpinWheel, { amount: 1, toLimit: 16, ceiling: 35, sliceValues: budgetWheelSlices(budget), sharkOffer: false })
      );
   it('draws eight slices with the owner\'s numbers, and one "try again"', () => {
      for (const [budget, numbers] of [
         [5, ['+$1', '+$1', '+$2', '+$1', '+$1', '+$2', '+$5']],
         [2, ['+$1', '+$1', '+$2', '+$1', '+$1', '+$1', '+$2']]
      ] as const) {
         const html = wheel(budget);
         expect((html.match(/<radialGradient id="lswS\d+"/g) ?? []).length).toBe(8);
         const labels = [...html.matchAll(/>\s*(\+\$\d)\s*</g)].map((m) => m[1]);
         expect(labels).toEqual([...numbers]);
         expect((html.match(/TRY/g) ?? []).length).toBe(1);
         expect(html).not.toContain('+$3');
         expect(html).not.toContain('+$4');
      }
   });
   it('without a slice set it is the first spin ladder wheel (ten slices)', () => {
      const html = renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 3, toLimit: 18, ceiling: 35 }));
      expect((html.match(/<radialGradient id="lswS\d+"/g) ?? []).length).toBe(10);
      expect(html).toContain('+$5');
   });
});
