import { readFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import LimitClaimCard from '@/views/dashboard-v2/components/LimitClaimCard';
import LimitSpinWheel from '@/views/dashboard-v2/components/LimitSpinWheel';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { BakeryView } from '@/views/pandesal/BakeryPage';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { BakeryVisitLink, PandesalBasketChip, TradePandesalLink } from '@/views/pandesal/entry';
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
   lost: { title: 'Try again next time', body: 'No raise this time. Thank you for paying.', bar: { have: 3, need: 5, line: '2 more and you get +$1 for sure' } }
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
      expect(chip?.textContent).toBe('42 · Trade+$1 ready');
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
