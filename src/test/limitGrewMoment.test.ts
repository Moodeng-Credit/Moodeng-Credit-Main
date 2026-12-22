import { act, createElement, type ReactElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CARD_SWITCHES_OFF, setCardSwitches } from '@/lib/cardSwitches';
import ClaimCardPreview from '@/views/dashboard-v2/ClaimCardPreview';
import LimitClaimCardV2 from '@/views/dashboard-v2/components/LimitClaimCardV2';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { CurrentLimitProvider } from '@/views/dashboard-v2/currentLimit';
import { getLostSpinView, tierWheelSlices } from '@/views/dashboard-v2/limitSpinDisplay';

// "Your limit grew" (the claim card and a won spin; design "credit line dial", 2026-12-22): before the tap only the
// limit they have and "+$?"; after it the line steps back and runs to its end, on the new limit. Their top is never
// shown, though the server's answer holds it. Made-up numbers.

const locale = { current: 'en' };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: locale.current }) }));
const TOP = 47;
const server = vi.hoisted(() => ({ waiting: 5, answer: { claimed: 5, newLimit: 20 } }));
vi.mock('@/hooks/useLimitClaims', async (original) => ({
   ...(await original<object>()),
   useLimitClaims: () => ({ claims: { total: server.waiting, sureWaiting: false }, known: true }),
   useClaimLimitIncrease: () => ({
      isPending: false,
      isError: false,
      mutate: (_: unknown, options?: { onSuccess?: (answer: unknown) => void }) => {
         server.waiting = 0;
         options?.onSuccess?.(server.answer);
      }
   })
}));
vi.mock('@/hooks/useLimitCeiling', async (original) => ({
   ...(await original<object>()),
   useLimitCeilingState: () => ({ ceiling: { ceiling: TOP }, known: true })
}));
vi.mock('@/hooks/useBorrowAgain', () => ({ useBorrowAgain: () => null }));

let host: HTMLDivElement;
let root: Root;
const reducedMotion = (matches: boolean) =>
   Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
         matches: matches && query.includes('reduce'),
         media: query,
         addEventListener() {},
         removeEventListener() {}
      })
   });
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   locale.current = 'en';
   Object.assign(server, { waiting: 5, answer: { claimed: 5, newLimit: 20 } });
   setCardSwitches({ ...CARD_SWITCHES_OFF, cardsV2: true });
   reducedMotion(true);
   host = document.createElement('div');
   document.body.appendChild(host);
   root = createRoot(host);
});
afterEach(() => {
   act(() => root.unmount());
   host.remove();
   vi.useRealTimers();
   setCardSwitches(CARD_SWITCHES_OFF);
});
const mount = (element: ReactElement) => act(async () => root.render(createElement(MemoryRouter, null, element)));
const find = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const tap = (id: string) => act(async () => find(id)?.click());
/** What is read and what is heard. */
const said = () =>
   `${host.textContent} ${[...host.querySelectorAll('[aria-label]')].map((element) => element.getAttribute('aria-label')).join(' ')}`;
const amounts = () => [...new Set([...said().matchAll(/\$(\d+)/g)].map((match) => Number(match[1])))].sort((a, b) => a - b);
const claimCard = () => createElement(CurrentLimitProvider, { value: 15, children: createElement(LimitClaimCardV2) });
const fraction = () => Number(find('limit-dial')?.getAttribute('data-fraction'));

describe('the claim card', () => {
   for (const lang of ['en', 'fil']) {
      it(`before the tap: "+$?" and the limit they have; after it: the raise and the new limit; never the top (${lang})`, async () => {
         locale.current = lang;
         await mount(claimCard());
         expect(find('cards2-tag')?.textContent).toBe('+$?');
         expect(find('growing-dial-number')?.textContent).toBe('$15');
         expect(fraction()).toBe(1);
         expect(amounts()).toEqual([15]);
         await tap('limit-claim-button');
         expect(find('cards2-tag')?.textContent).toBe('+$5');
         expect(find('growing-dial-number')?.textContent).toBe('$20');
         expect(fraction()).toBe(1);
         expect(amounts()).toEqual([5, 20]);
         expect(said()).not.toContain(String(TOP));
         // No way further is drawn: no path, no sign with a next number.
         expect(find('cards2-path')).toBeNull();
         expect(host.querySelector('[data-sign]')).toBeNull();
      });
   }
   it('the limit is not known: the line without a number, still nothing about the raise', async () => {
      await mount(createElement(LimitClaimCardV2));
      expect(find('growing-dial-number')).toBeNull();
      expect(amounts()).toEqual([]);
   });
   it('with motion: the line steps back, runs forward to exactly the end, and the number goes with it', async () => {
      reducedMotion(false);
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
      await mount(claimCard());
      await tap('limit-claim-button');
      const frames: [number, number][] = [];
      for (let t = 0; t < 1500; t += 16) {
         await act(async () => vi.advanceTimersByTime(16));
         frames.push([fraction(), Number(find('growing-dial-number')?.textContent?.slice(1))]);
      }
      const lines = frames.map(([line]) => line);
      const turn = lines.indexOf(Math.min(...lines));
      expect(lines[turn]).toBeCloseTo(0.75, 1);
      expect(frames[turn][1]).toBe(15);
      const forward = frames.slice(turn);
      expect(forward.every(([line, number], i) => i === 0 || (line >= forward[i - 1][0] && number >= forward[i - 1][1]))).toBe(true);
      expect(forward.filter(([line]) => line > 0.76 && line < 0.99).length).toBeGreaterThan(5);
      expect(Math.max(...lines)).toBe(1);
      expect(frames.at(-1)).toEqual([1, 20]);
      // Read out once, at the end.
      expect(find('growing-dial')?.getAttribute('aria-hidden')).toBeNull();
      expect(host.querySelector('[role="img"][aria-label="Your limit: $20"]')).not.toBeNull();
   });
   it('the team’s sample: the same card, made-up numbers, no server', async () => {
      await mount(createElement(ClaimCardPreview, { done: false }));
      expect(amounts()).toEqual([15]);
      await tap('limit-claim-button');
      expect(find('growing-dial-number')?.textContent).toBe('$20');
      await mount(createElement(ClaimCardPreview, { key: 'done', done: true }));
      expect(find('limit-claim-done')?.getAttribute('data-state')).toBe('after');
      expect(find('growing-dial-number')?.textContent).toBe('$20');
   });
});

describe('a won spin', () => {
   const wheel = (props: Partial<Parameters<typeof LimitSpinWheel>[0]>) =>
      createElement(LimitSpinWheel, {
         amount: 2,
         toLimit: 17,
         ceiling: TOP,
         sliceValues: tierWheelSlices([1, 2], 2),
         teaser: false,
         sharkOffer: false,
         ...props
      });
   it('no line before it lands; then the new limit, never the top', async () => {
      await mount(wheel({}));
      expect(find('limit-dial')).toBeNull();
      await tap('cards2-spin-hub');
      expect(find('growing-dial-number')?.textContent).toBe('$17');
      expect(fraction()).toBe(1);
      expect(said()).not.toContain(String(TOP));
   });
   it('a miss, or a raise that waits to be claimed: no line (the limit has not moved)', async () => {
      await mount(wheel({ amount: 0, toLimit: 15, sliceValues: tierWheelSlices([1, 2]), lost: getLostSpinView({ locale: 'en' }) }));
      await tap('cards2-spin-hub');
      expect(find('limit-spin-lost')).not.toBeNull();
      expect(find('limit-dial')).toBeNull();
      await mount(createElement('div', { key: 'waits' }, wheel({ claimWaits: true })));
      await tap('cards2-spin-hub');
      expect(find('limit-dial')).toBeNull();
      expect(said()).not.toMatch(/\$17/);
   });
});
