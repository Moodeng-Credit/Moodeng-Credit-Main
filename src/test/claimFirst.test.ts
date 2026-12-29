import { act, createElement } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ClaimPage from '@/app/claim/page';
import { CARD_SWITCHES_OFF, setCardSwitches } from '@/lib/cardSwitches';
import { amountAfterClaim, CLAIM_EMPTY_MS, CLAIM_WAIT_MS, type ClaimFirstStep, useClaimFirst } from '@/views/dashboard/useClaimFirst';

// A raise that waits is claimed before the loan form opens, and on its own page moodeng.app/claim. Made-up numbers.

const server = { claims: { total: 0, sureWaiting: false } as { total: number; sureWaiting: boolean; proof?: 'send' }, settled: true };
vi.mock('@/i18n', () => ({ useLocalization: () => ({ locale: 'en' }) }));
vi.mock('react-redux', () => ({ useSelector: () => ({ cs: 25, isDidit: 'ACTIVE' }) }));
vi.mock('@/hooks/usePace', () => ({ usePace: () => ({ pace: { limit: 25, quest: null }, known: true }) }));
vi.mock('@/hooks/useBorrowAgain', () => ({ useBorrowAgain: () => 30 }));
vi.mock('@/views/shareWins/ShareWinButton', () => ({ default: () => null, ShareWinCard: () => null }));
vi.mock('@/hooks/useLimitClaims', () => ({
   useLimitClaims: () => ({ claims: server.claims, known: server.settled, settled: server.settled }),
   useClaimLimitIncrease: () => ({
      isPending: false,
      isError: false,
      mutate: (_: unknown, options?: { onSuccess?: (answer: unknown) => void }) => {
         server.claims = { total: 0, sureWaiting: false };
         options?.onSuccess?.({ claimed: 5, newLimit: 30, remaining: 0, waiting: null });
      }
   })
}));

let root: Root;
let box: HTMLDivElement;
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   vi.useFakeTimers();
   setCardSwitches({ ...CARD_SWITCHES_OFF, cardsV2: true });
   server.claims = { total: 0, sureWaiting: false };
   server.settled = true;
   box = document.body.appendChild(document.createElement('div'));
   root = createRoot(box);
});
afterEach(() => {
   act(() => root.unmount());
   box.remove();
   setCardSwitches(CARD_SWITCHES_OFF);
   vi.useRealTimers();
});

describe('before the loan form', () => {
   let first: ReturnType<typeof useClaimFirst>;
   let seen: ClaimFirstStep[] = [];
   const Probe = (props: { on: boolean; opened: boolean; ready: boolean }) => {
      first = useClaimFirst(props);
      seen.push(first.step);
      return null;
   };
   const show = (props: Partial<{ on: boolean; opened: boolean; ready: boolean }> = {}) => {
      seen = [];
      act(() => root.render(createElement(Probe, { on: true, opened: true, ready: true, ...props })));
      return first.step;
   };

   it('nothing waits: the form, as before', () => {
      expect(show()).toBe('form');
   });
   it('a raise waits: the card, then the form once they are done, and the form is never shown first', () => {
      server.claims.total = 5;
      expect(show()).toBe('claim');
      expect(seen).not.toContain('form');
      act(() => first.done());
      expect(first.step).toBe('form');
   });
   it('after the claim the card stays until they close it', () => {
      server.claims.total = 5;
      show();
      server.claims = { total: 0, sureWaiting: false };
      act(() => first.onClaimed());
      act(() => vi.advanceTimersByTime(60_000));
      expect(first.step).toBe('claim');
   });
   it('"Not now" is asked again the next time the form opens', () => {
      server.claims.total = 5;
      show();
      act(() => first.done());
      show({ opened: false });
      expect(show()).toBe('claim');
   });
   it('a raise that arrives while they fill in the form never takes the form away', () => {
      show();
      server.claims = { total: 5, sureWaiting: false };
      expect(show()).toBe('form');
   });
   it('off (the request sends itself, a tour): the form, also when it is on again a moment later', () => {
      server.claims.total = 5;
      expect(show({ on: false })).toBe('form');
      expect(show({ on: true })).toBe('form');
   });
   it('waits for the answer and for their loans, but never longer than the limit', () => {
      server.settled = false;
      expect(show()).toBe('wait');
      act(() => vi.advanceTimersByTime(CLAIM_WAIT_MS));
      expect(first.step).toBe('form');
      show({ opened: false });
      server.settled = true;
      server.claims.total = 5;
      expect(show({ ready: false })).toBe('wait');
      expect(show({ ready: true })).toBe('claim');
   });
   it('claimed in another tab: the empty screen goes on to the form', () => {
      server.claims.total = 5;
      show();
      server.claims = { total: 0, sureWaiting: false };
      show();
      act(() => vi.advanceTimersByTime(CLAIM_EMPTY_MS));
      expect(first.step).toBe('form');
   });
   it('papers still missing for the raise: not here', () => {
      server.claims = { total: 5, sureWaiting: false, proof: 'send' };
      expect(show()).toBe('form');
   });
});

describe('the amount after a claim', () => {
   it('empty, or all they could borrow before: all they can borrow now', () => {
      expect(amountAfterClaim('', 25, 30)).toBe('30');
      expect(amountAfterClaim('25', 25, 30)).toBe('30');
   });
   it('they chose less: it stays', () => {
      expect(amountAfterClaim('10', 25, 30)).toBeNull();
   });
   it('nothing free after the claim: it stays', () => {
      expect(amountAfterClaim('', 0, 0)).toBeNull();
   });
});

describe('moodeng.app/claim', () => {
   const open = () =>
      act(() =>
         root.render(
            createElement(
               MemoryRouter,
               { initialEntries: ['/claim'] },
               createElement(
                  Routes,
                  null,
                  createElement(Route, { path: '/claim', element: createElement(ClaimPage) }),
                  createElement(Route, { path: '/dashboard', element: 'home' })
               )
            )
         )
      );
   const tap = (id: string) => act(() => (box.querySelector(`[data-testid="${id}"]`) as HTMLElement).click());

   it('shows the limit they have and not the raise, then the new limit after the tap', () => {
      server.claims.total = 5;
      open();
      expect(box.textContent).toContain('You earned a limit increase');
      // Only the limit they already have, never the raise or where it lands.
      expect(box.textContent?.match(/\$\d+/g)).toEqual(['$25']);
      tap('limit-claim-button');
      expect(box.querySelector('[data-testid="claim-page"]')).not.toBeNull();
      expect(box.textContent).toContain('$30');
      expect(box.querySelector('[data-testid="limit-claim-request"]')).not.toBeNull();
      tap('cards2-nice');
      expect(box.textContent).toBe('home');
   });
   it('nothing waits for the person signed in: their dashboard', () => {
      open();
      expect(box.textContent).toBe('home');
   });
   it('still reading: neither yet', () => {
      server.settled = false;
      open();
      expect(box.textContent).not.toBe('home');
   });
});
