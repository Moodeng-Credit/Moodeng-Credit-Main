import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { INCOME_LADDER_FROM, LADDER5_FROM } from '@/config/creditTiers';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import NextLoanCard from '@/views/dashboard-v2/components/NextLoanCard';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';
import type { DashboardV2Due } from '@/views/dashboard-v2/types';

// "Your next loan" and the wheel, rendered for real (the helpers have their own tests in
// limitSpinDisplay.test.ts): what a borrower on the rule since the switch (my_limit_ceiling mode 'budget')
// actually reads. A full-limit loan held into its 2nd half and paid on time grows the limit by their own
// step; paid earlier, but 7 days or more after funding, it gets one spin that usually adds nothing; sooner,
// nothing. Made-up loans.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
vi.mock('@/lib/isLikelyPhilippines', () => ({ isLikelyPhilippines: () => false }));

const DAY = 86_400_000;
const TODAY = LADDER5_FROM + 40 * DAY;
const due = (daysToDue: number, daysSinceFunded: number, principal: number, now = TODAY, isOverdue = false): DashboardV2Due =>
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
      isOverdue
   }) as DashboardV2Due;
// Step $5, at most $5 in 30 days, nothing used.
const STEP5 = { mode: 'budget', prior: 'step', budget: 5, budgetLeft: 5, step: 5, prizes: [1, 2], earlyDays: 7 } as const;
// Step $1, at most $3 in 30 days, from a $10 limit.
const STEP1 = { mode: 'budget', prior: 'step', budget: 3, budgetLeft: 3, step: 1, prizes: [1], earlyDays: 7 } as const;
const words = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
const card = (props: Partial<Parameters<typeof NextLoanCard>[0]>, lang = 'en') => {
   locale.current = lang;
   // The visible words only.
   return words(
      renderToStaticMarkup(
         createElement(NextLoanCard, { dues: [], limit: 15, nextLimit: 15, ceiling: 35, ladder: STEP5, now: TODAY, ...props })
      )
   );
};
// Nothing on this rule may still say "pay any time", name a prize, or use the +$10 wording.
const NEVER = /any ?time|anytime|anumang oras|Spin:|\+\$\d|this month|ngayong buwan|Small raise|Full raise|wallet|keeps your limit/i;

describe('"Your next loan" on the rule since the switch', () => {
   it('the first 7 days: the day the limit grows, and that paying before day 7 adds nothing', () => {
      const text = card({ dues: [due(26, 4, 15)] });
      expect(text).toContain('$20');
      expect(text).toContain('↑ from $15');
      expect(text).toMatch(/Pay from [A-Z][a-z]{2} \d+ to grow your limit\. Before [A-Z][a-z]{2} \d+, paying adds nothing\./);
      expect(text).toContain('Not yet');
      expect(text).toContain('Best days');
      expect(text).toContain('Pay between');
      expect(text).not.toMatch(NEVER);
      expect(text).not.toMatch(/one spin|2nd half|Limit stays/);
   });
   it('after day 7, before the 2nd half: paying now gets one spin, and it is said that a spin may add nothing', () => {
      const text = card({ dues: [due(20, 10, 15)] });
      expect(text).toContain('$20');
      expect(text).toMatch(/Pay from [A-Z][a-z]{2} \d+ to grow your limit\. Pay now: one spin, no sure raise\./);
      expect(text).not.toMatch(NEVER);
      expect(text).not.toMatch(/paying adds nothing/);
   });
   it('in the 2nd half: pay now, the limit grows by their step, as one number', () => {
      const text = card({ dues: [due(10, 20, 15)] });
      expect(text).toContain('$20');
      expect(text).toContain('↑ from $15');
      expect(text).toContain('Pay now: these are your best days.');
      expect(text).not.toContain('$20+');
      expect(text).not.toMatch(NEVER);
      expect(text).not.toMatch(/one spin|Pay from/);
   });
   it('the dates are the days that grow the limit: from the 2nd half to the due day', () => {
      // Funded 4 days ago, due in 26: the halfway day is 11 days from now.
      const text = card({ dues: [due(26, 4, 15)] });
      const day = (offset: number) =>
         new Date(TODAY + offset * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
      expect(text).toContain(`Pay from ${day(11)} to grow your limit. Before ${day(3)}, paying adds nothing.`);
      expect(text).toContain(`Pay between ${day(11)} – `);
   });
   it('in Filipino', () => {
      const tooEarly = card({ dues: [due(26, 4, 15)] }, 'fil');
      expect(tooEarly).toMatch(/Magbayad mula [A-Z][a-z]{2} \d+ para tumaas ang limit mo\. Bago ang [A-Z][a-z]{2} \d+, walang dagdag\./);
      expect(tooEarly).toContain('Hindi pa');
      expect(tooEarly).toContain('↑ mula $15');
      const early = card({ dues: [due(20, 10, 15)] }, 'fil');
      expect(early).toMatch(
         /Magbayad mula [A-Z][a-z]{2} \d+ para tumaas ang limit mo\. Kapag ngayon: isang spin, walang siguradong dagdag\./
      );
      expect(card({ dues: [due(10, 20, 15)] }, 'fil')).toContain('Magbayad na: ito ang pinakamagandang araw mo.');
      for (const text of [tooEarly, early]) expect(text).not.toMatch(NEVER);
   });
   it('a step of $1 from a $10 limit: its own numbers only', () => {
      const early = card({ dues: [due(20, 10, 10)], limit: 10, nextLimit: 10, ceiling: 25, ladder: STEP1 });
      expect(early).toContain('$11');
      expect(early).toContain('↑ from $10');
      expect(early).not.toMatch(/\$15|\$20|\$25|\$35/);
      expect(early).not.toMatch(NEVER);
      const late = card({ dues: [due(10, 20, 10)], limit: 10, nextLimit: 10, ceiling: 25, ladder: STEP1 });
      expect(late).toContain('$11');
      expect(late).not.toContain('$12');
   });
   it('less is left of the month than their step: the number is what is left', () => {
      const text = card({ dues: [due(10, 20, 17)], limit: 17, nextLimit: 17, ladder: { ...STEP5, budgetLeft: 3 } });
      expect(text).toContain('$20');
      expect(text).not.toContain('$22');
   });
   it("this month's growth is used up: the limit they have, no promise, and one plain line", () => {
      const text = card({ dues: [due(26, 4, 20)], limit: 20, nextLimit: 20, ladder: { ...STEP5, budgetLeft: 0 } });
      expect(text).toContain('$20');
      expect(text).toContain('Stays the same');
      expect(text).toContain('Your limit already grew this month. Keep paying on time.');
      expect(text).not.toMatch(/Spin|\+\$|Pay from|top limit|one spin/);
      const none = card({ dues: [], limit: 20, nextLimit: 20, ladder: { ...STEP5, budgetLeft: 0 } });
      expect(none).toContain('Your limit already grew this month. Keep paying on time.');
      expect(none).not.toMatch(/top limit|\+\$/);
   });
   it('their step or what is left of the month is not known: no number is promised anywhere', () => {
      for (const ladder of [
         { ...STEP5, budgetLeft: null },
         { ...STEP5, step: null }
      ]) {
         const text = card({ dues: [due(20, 10, 15)], ladder });
         expect(text).toContain('Can grow');
         expect(text).toMatch(/Pay from [A-Z][a-z]{2} \d+ to grow your limit\./);
         // ("$16.50" is the amount to pay back, not a limit.)
         expect(text).toContain('Amount $16.50');
         expect(text.replace('Amount $16.50', '')).not.toMatch(/\+\$\d|\$16|\$20|↑ from/);
      }
   });
   it('no loan out: three plain steps, the next number only when it is known', () => {
      const text = card({});
      expect(text).toContain('Borrow your full $15');
      expect(text).toContain('Pay in the 2nd half of your loan, on time');
      expect(text).toContain('Your limit grows: $20');
      expect(text).not.toMatch(NEVER);
      expect(text).not.toMatch(/spin/i);
      const unknown = card({ ladder: { ...STEP5, budgetLeft: null } });
      expect(unknown).toContain('Your limit grows');
      expect(unknown).not.toMatch(/Your limit grows: \$/);
      const fil = card({}, 'fil');
      expect(fil).toContain('Magbayad sa 2nd half ng loan mo, on time');
      expect(fil).toContain('Tataas ang limit mo: $20');
   });
   it('a loan smaller than their limit: no growth is promised for it', () => {
      const text = card({ dues: [due(20, 10, 10)] });
      expect(text).toContain('Borrow your full $15 next time to grow your limit.');
      expect(text).not.toMatch(/one spin|Pay from/);
   });
   it('a loan that is already late: pay as soon as you can, and no next number (a late repayment adds nothing here)', () => {
      const text = card({ dues: [due(-2, 32, 15, TODAY, true)] });
      expect(text).toContain('Your loan is late. Pay as soon as you can.');
      expect(text).toContain('Stays the same');
      expect(text).not.toMatch(/\$20|↑ from|one spin|best days\./i);
   });
   it('the ceiling has not loaded: facts only, whatever the rule turns out to be', () => {
      const text = card({ dues: [due(26, 4, 15)], rulesKnown: false });
      expect(text).toContain('$15');
      expect(text).toContain('Pay by');
      expect(text).not.toMatch(/Spin|spin|\+\$|any time|2nd half|Stays|Not yet|Best days|grow/i);
   });
   it('at their top: nothing to promise', () => {
      const text = card({ dues: [due(10, 20, 35)], limit: 35, nextLimit: 35, atCeiling: true });
      expect(text).not.toMatch(/one spin|\+\$\d|Pay from|↑ from/);
   });
   it('never a word about other borrowers, a tier, an income band, or the banned words', () => {
      const all = [
         card({ dues: [due(26, 4, 15)] }),
         card({ dues: [due(20, 10, 15)] }),
         card({ dues: [due(10, 20, 15)] }),
         card({}),
         card({ dues: [due(26, 4, 15)] }, 'fil'),
         card({ dues: [due(20, 10, 15)] }, 'fil'),
         card({}, 'fil')
      ].join(' ');
      expect(all).not.toMatch(/\btier\b|STARTER|CORE|GROWTH|PRIME|NO LOAN|others|other borrowers|ibang borrower|income|kita\b/i);
      expect(all).not.toMatch(/bet\b|gambl|jackpot|cashback|win money|sugal/i);
   });
});

describe('"Your next loan" for the other rules is unchanged', () => {
   it('+$10 steps: the 2nd-half wording, no spin', () => {
      const text = card({ dues: [due(26, 4, 15)], nextLimit: 25, ceiling: 45, ladder: { mode: 'step', prior: 'step' } });
      expect(text).toContain('$25');
      expect(text).toContain('↑ from $15');
      expect(text).toContain('Pay between');
      expect(text).toMatch(/keeps your limit at \$15/);
      expect(text).not.toMatch(/Spin|one spin|Not yet/);
   });
   it('no rule passed at all (ladder null): the +$10 wording, never a spin', () => {
      const text = card({ dues: [due(26, 4, 15)], nextLimit: 25, ceiling: 35, ladder: null });
      expect(text).toContain('Pay between');
      expect(text).not.toMatch(/Spin|spin/);
   });
   it('a loan funded on the first spin ladder (before the switch): the first spin wording, as before', () => {
      const then = INCOME_LADDER_FROM + 5 * DAY;
      const text = card({
         dues: [due(29.9, 0.1, 15, then)],
         nextLimit: 17,
         ceiling: 35,
         ladder: { ...STEP5, prior: 'spin' },
         now: then
      });
      expect(text).toContain('Spin: +$2 to +$5');
      expect(text).toMatch(/Pay anytime\. Your spin unlocks/);
      expect(text).not.toMatch(/Not yet|no sure raise/);
   });
   it('the same borrower, a loan funded after the switch: the rule since the switch', () => {
      const text = card({ dues: [due(20, 10, 15)], ladder: { ...STEP5, prior: 'spin' } });
      expect(text).toContain('Pay now: one spin, no sure raise.');
      expect(text).not.toContain('+$2 to +$5');
      expect(text).not.toMatch(NEVER);
   });
});

describe('a loan from before the switch held by a borrower on the rule since the switch', () => {
   const DAY_MS = 86_400_000;
   it('a +$10 loan whose 2nd half falls after the switch: the next number is cut to their step', () => {
      // Funded 3 days before the switch, looked at 2 days before it: its 2nd half starts after the switch.
      const then = LADDER5_FROM - 2 * DAY_MS;
      const text = card({ dues: [due(29, 1, 15, then)], nextLimit: 25, ladder: { ...STEP5, prior: 'step' }, now: then });
      expect(text).toContain('$20');
      expect(text).not.toContain('$25');
      expect(text).toContain('Pay between');
      // Step $1: 15 → 16.
      const one = card({ dues: [due(29, 1, 15, then)], nextLimit: 25, ladder: { ...STEP1, prior: 'step' }, now: then });
      expect(one).toContain('$16');
      expect(one).not.toContain('$25');
   });
   it('no loan out in the days before the switch: the promise is cut already (a loan taken now is repaid after it)', () => {
      const then = LADDER5_FROM - 2 * DAY_MS;
      const text = card({ dues: [], nextLimit: 25, ladder: { ...STEP5, prior: 'step' }, now: then });
      expect(text).toContain('Your limit goes up: $20');
      expect(text).not.toContain('$25');
      // First spin ladder, no loan out: "+$2 to +$5" becomes what a step of $1 allows.
      const spin = card({ dues: [], nextLimit: 17, ladder: { ...STEP1, prior: 'spin' }, now: then });
      expect(spin).toContain('Spin: +$1');
      expect(spin).not.toMatch(/\+\$2|\+\$5|\$17/);
   });
   it('the same loans for a borrower still on the +$10 steps (the server says so): untouched', () => {
      const then = LADDER5_FROM - 2 * DAY_MS;
      expect(card({ dues: [due(29, 1, 15, then)], nextLimit: 25, ladder: { mode: 'step', prior: 'step' }, now: then })).toContain('$25');
      expect(card({ dues: [], nextLimit: 25, ladder: { mode: 'step', prior: 'step' }, now: then })).toContain('Your limit goes up: $25');
   });
});

describe("the wheel with the borrower's own slices", () => {
   const wheel = (prizes: number[], props: Partial<Parameters<typeof LimitSpinWheel>[0]> = {}) => {
      locale.current = 'en';
      return renderToStaticMarkup(
         createElement(LimitSpinWheel, {
            amount: 1,
            toLimit: 16,
            ceiling: 35,
            sliceValues: tierWheelSlices(prizes),
            teaser: false,
            sharkOffer: false,
            ...props
         })
      );
   };
   it('draws eight slices: their own prizes, and "try again" on every other one', () => {
      for (const [prizes, numbers] of [
         [[1], ['+$1', '+$1', '+$1', '+$1']],
         [
            [1, 2],
            ['+$1', '+$2', '+$1', '+$1']
         ],
         [
            [3, 5],
            ['+$3', '+$5', '+$3', '+$3']
         ]
      ] as const) {
         const html = wheel([...prizes]);
         expect((html.match(/<radialGradient id="lswS\d+"/g) ?? []).length).toBe(8);
         const labels = [...html.matchAll(/>\s*(\+\$\d)\s*</g)].map((m) => m[1]);
         expect(labels).toEqual([...numbers]);
         expect((html.match(/TRY/g) ?? []).length).toBe(4);
         // Nothing from the first spin ladder's wheel, nothing from anyone else's list.
         for (const other of ['+$1', '+$2', '+$3', '+$4', '+$5']) {
            if (!numbers.includes(other as never)) expect(html).not.toContain(other);
         }
      }
   });
   it('without a slice set it is the first spin ladder wheel (ten slices)', () => {
      const html = renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 3, toLimit: 18, ceiling: 35 }));
      expect((html.match(/<radialGradient id="lswS\d+"/g) ?? []).length).toBe(10);
      expect(html).toContain('+$5');
   });
   it('a lost spin still starts as a wheel to turn (the result is not given away before the spin)', () => {
      const lost = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale: 'en' });
      const text = words(wheel([1, 2], { amount: 0, toLimit: 15, lost }));
      expect(text).toContain('You earned a spin!');
      expect(text).not.toContain('Try again next time');
      expect(text).not.toContain('for sure');
   });
   it('a lost spin with no slice list of their own: no wheel at all, the kind words and the bar', () => {
      const lost = getLostSpinView({ notches: 2, notchesFor: 5, sureWaiting: false, locale: 'en' });
      const html = renderToStaticMarkup(
         createElement(LimitSpinWheel, { amount: 0, toLimit: 15, ceiling: 35, sliceValues: null, teaser: false, lost })
      );
      const text = words(html);
      expect(text).toContain('Try again next time');
      expect(text).toContain('No raise this time. Thank you for paying.');
      expect(text).toContain('3 more and you get +$1 for sure');
      // Five parts of the bar, two filled.
      expect(html).toContain('data-testid="limit-spin-notches"');
      expect((html.match(/h-2\.5 flex-1 rounded-full bg-\[#6010D2\]/g) ?? []).length).toBe(2);
      expect((html.match(/h-2\.5 flex-1 rounded-full/g) ?? []).length).toBe(5);
      // No wheel of anyone's, no "+$0", no "New limit", no badge, no celebration.
      expect(html).not.toContain('radialGradient');
      expect(text).not.toMatch(/\+\$0|\+\$2|\+\$5|New limit|Loan paid back|On-time payer|Top of the ladder|Win \+\$1/);
   });
   it('the bar filled by this spin: the +$1 is theirs', () => {
      const lost = getLostSpinView({ notches: 0, notchesFor: 5, sureWaiting: true, locale: 'en' });
      const html = renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 0, toLimit: 15, sliceValues: null, lost }));
      expect(words(html)).toContain('You filled the bar: +$1 is yours.');
      expect((html.match(/h-2\.5 flex-1 rounded-full bg-\[#6010D2\]/g) ?? []).length).toBe(5);
   });
   it('a lost spin in Filipino', () => {
      const lost = getLostSpinView({ notches: 4, notchesFor: 5, sureWaiting: false, locale: 'fil' });
      const text = words(renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 0, toLimit: 15, sliceValues: null, lost })));
      expect(text).toContain('Subukan ulit sa susunod');
      expect(text).toContain('1 pa at sigurado na ang +$1 mo');
   });
   it('a raise that waits to be claimed never reads "New limit" (the limit has not moved)', () => {
      // (A result that needs no spin renders at once: the whole raise is a bonus.)
      const moved = words(renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 0, bonus: 1, toLimit: 16, ceiling: 35 })));
      expect(moved).toContain('New limit');
      const waits = words(
         renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 0, bonus: 1, toLimit: 16, ceiling: 35, claimWaits: true }))
      );
      expect(waits).not.toContain('New limit');
      expect(waits).not.toMatch(/\$16|On-time payer|Top of the ladder/);
   });
});
