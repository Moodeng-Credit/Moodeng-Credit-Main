import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import '@/test/showRaiseAmounts';

import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';

// The first-look spin wheel, rendered for real, for a borrower on the rule since the switch. (What the home says about
// their next payment and the limit: borrowerHome.test.ts and homeRules.test.ts.)

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));

const words = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();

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
      const lost = getLostSpinView({ locale: 'en' });
      const text = words(wheel([1, 2], { amount: 0, toLimit: 15, lost }));
      expect(text).toContain('You earned a spin!');
      expect(text).not.toContain('Try again next time');
      expect(text).not.toContain('for sure');
   });
   it('a lost spin with no slice list of their own: no wheel at all, the kind words only (no bar since 2026-12-06)', () => {
      const lost = getLostSpinView({ locale: 'en' });
      const html = renderToStaticMarkup(
         createElement(LimitSpinWheel, { amount: 0, toLimit: 15, ceiling: 35, sliceValues: null, teaser: false, lost })
      );
      const text = words(html);
      expect(text).toContain('Try again next time');
      expect(text).toContain('No raise this time. Thank you for paying.');
      // The bar to a sure +$1 is gone.
      expect(text).not.toContain('for sure');
      expect(html).not.toContain('limit-spin-notches');
      expect(html).not.toMatch(/h-2\.5 flex-1 rounded-full/);
      // No wheel of anyone's, no "+$0", no "New limit", no badge, no celebration.
      expect(html).not.toContain('radialGradient');
      expect(text).not.toMatch(/\+\$0|\+\$2|\+\$5|New limit|Loan paid back|On-time payer|Top of the ladder|Win \+\$1/);
   });
   it('a lost spin in Filipino', () => {
      const lost = getLostSpinView({ locale: 'fil' });
      const text = words(renderToStaticMarkup(createElement(LimitSpinWheel, { amount: 0, toLimit: 15, sliceValues: null, lost })));
      expect(text).toContain('Subukan ulit sa susunod');
      expect(text).toContain('Walang dagdag ngayon. Salamat sa pagbabayad.');
      expect(text).not.toContain('sigurado');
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
