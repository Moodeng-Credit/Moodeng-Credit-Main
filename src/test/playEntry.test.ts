import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';

import { store } from '@/store/store';
import DashboardV2 from '@/views/dashboard-v2/DashboardV2';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { GamesAccountRow, PlayEntryCard } from '@/views/pandesal/entry';
import { createMockPandesalApi, makeWorld, type MockWorld } from '@/views/pandesal/mockApi';

// One fixed moment and zone (the sample dashboard draws "Today" on its due bars), set before any import runs.
const box = vi.hoisted(() => {
   process.env.TZ = 'Asia/Bangkok';
   vi.useFakeTimers({ now: new Date('2026-12-01T05:00:00Z'), toFake: ['Date'] });
   return { locale: 'en' as 'en' | 'fil' };
});
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
// The live domain (no preview bar), a signed-in borrower with real data.
vi.mock('@/lib/previewHost', () => ({ isPreviewHost: () => false }));
// Wallet card needs the chain providers; untouched by this branch, so it stands in as a marker.
vi.mock('@/views/account/WalletBalanceCard', () => ({ default: () => createElement('i', { 'data-stub': 'wallet' }) }));
vi.mock('@/hooks/useIsBorrower', () => ({ useIsBorrower: () => true }));
vi.mock('@/views/dashboard-v2/useDashboardV2Preview', () => ({
   useDashboardV2Preview: () => ({
      model: SAMPLE_STATES.verified,
      previewState: 'real',
      isReal: true,
      isSignedIn: true,
      isReady: true,
      language: box.locale,
      previewSearch: '',
      previewParams: false
   })
}));

const FIX = 'src/test/fixtures/play-entry/';
const CAPTURE = process.env.CAPTURE === '1';

type Tweak = (w: MockWorld) => void;
const dashboard = async (presets: string[], tweak?: Tweak) => {
   const world = makeWorld(...presets);
   tweak?.(world);
   const api = createMockPandesalApi(world);
   const client = new QueryClient();
   if (presets.length) {
      const summary = await api.summary();
      client.setQueryData(PANDESAL_KEYS.entry, entryFrom(summary, summary?.on.bakery ? await api.bakery() : null));
   }
   return renderToStaticMarkup(
      createElement(
         Provider,
         { store },
         createElement(
            QueryClientProvider,
            { client },
            createElement(
               PandesalApiProvider,
               { api },
               createElement(
                  MemoryRouter,
                  { initialEntries: ['/dashboard'] },
                  createElement(ToastProvider, null, createElement(DashboardV2) as ReactElement)
               )
            )
         )
      )
   );
};

const check = (name: string, markup: string) => {
   if (CAPTURE) {
      mkdirSync(FIX, { recursive: true });
      writeFileSync(FIX + name, markup);
      return;
   }
   expect(markup).toBe(readFileSync(FIX + name, 'utf8'));
};

const gamesHubOff: Tweak = (w) => Object.assign(w, { on: { ...w.on, games: false, hub: false } });

// Fixtures captured from the untouched origin/staging tree (CAPTURE=1, before any edit); never re-capture.
describe('switch off: the dashboard is exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      it(`everything off (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-off-${locale}.html`, await dashboard(['off']));
      });
      it(`read failed (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-broken-${locale}.html`, await dashboard(['broken']));
      });
      it(`still loading (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-loading-${locale}.html`, await dashboard([]));
      });
      it(`bakery on, games + hub off (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-games-off-${locale}.html`, await dashboard(['base'], gamesHubOff));
      });
   }
});

const CARD_RE = /<section[^>]*data-testid="play-entry-card"[\s\S]*?<\/section>/;
const text = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
// React's server render hoists a preload for each <img>: the card's own one is part of the card.
const ART_PRELOAD = '<link rel="preload" as="image" href="/tansan/h-dance.webp"/>';
const BANNED = /\b(bets?|betting|gambl\w*|jackpots?|cashback|win money|loans?|utang|pera|money|\$|₱|USDC)\b|[$₱]/i;
const setLeft =
   (n: number): Tweak =>
   (w) =>
      Object.assign(w, { play: { ...w.play, left: n } });

describe('switch on: the card on the dashboard', () => {
   it('is the ONLY difference from the base dashboard, and it sits last (after every loan section)', async () => {
      box.locale = 'en';
      const on = await dashboard(['base']);
      const card = on.match(CARD_RE)?.[0] ?? '';
      expect(card).not.toBe('');
      expect(on.split(ART_PRELOAD)).toHaveLength(2);
      expect(on.replace(CARD_RE, '').replace(ART_PRELOAD, '')).toBe(readFileSync(FIX + 'dashboard-games-off-en.html', 'utf8'));
      // Last child of the dashboard stack: nothing about the loan comes after it.
      expect(on.indexOf(card) + card.length).toBe(on.indexOf('</div></div></div>', on.indexOf(card)));
      expect(on.lastIndexOf('data-testid="play-entry-card"')).toBeGreaterThan(on.lastIndexOf('Pay on time'));
   });
   it('English: title, line, plays left, ONE purple "Play" to /play, Moodeng art', async () => {
      box.locale = 'en';
      const card = (await dashboard(['base'])).match(CARD_RE)?.[0] ?? '';
      expect(text(card)).toBe("Play & earn Pandesal Race Moodeng's friends. Win Pandesal for your Moodeng. 3 plays left today Play");
      expect(card.match(/bg-\[#6b55f7\]/g)).toHaveLength(1);
      expect(card).toContain('src="/tansan/h-dance.webp"');
      expect(card).not.toMatch(/gold|#f5b|#ffd34d/i);
   });
   it('Filipino (draft, native check)', async () => {
      box.locale = 'fil';
      const card = (await dashboard(['base'])).match(CARD_RE)?.[0] ?? '';
      expect(text(card)).toBe(
         'Maglaro at kumita ng Pandesal Makipagkarera sa mga kaibigan ni Moodeng. Manalo ng Pandesal para sa Moodeng mo. 3 laro pa ngayong araw Maglaro'
      );
   });
   it('plays left: 1 = singular; 0 = "Come back tomorrow" with no button', async () => {
      box.locale = 'en';
      const one = (await dashboard(['base'], setLeft(1))).match(CARD_RE)?.[0] ?? '';
      expect(text(one)).toContain('1 play left today Play');
      const none = (await dashboard(['base'], setLeft(0))).match(CARD_RE)?.[0] ?? '';
      expect(text(none)).toBe("Play & earn Pandesal Race Moodeng's friends. Win Pandesal for your Moodeng. Come back tomorrow");
      expect(none).not.toContain('<button');
      box.locale = 'fil';
      const noneFil = (await dashboard(['base'], setLeft(0))).match(CARD_RE)?.[0] ?? '';
      expect(text(noneFil)).toContain('Balik ka bukas');
      expect(noneFil).not.toContain('<button');
   });
   it('no forbidden words, nothing about loans or money, in either language and any state', async () => {
      for (const locale of ['en', 'fil'] as const) {
         box.locale = locale;
         for (const n of [0, 1, 3]) {
            const card = (await dashboard(['base'], setLeft(n))).match(CARD_RE)?.[0] ?? '';
            expect(text(card), `${locale} ${n}`).not.toMatch(BANNED);
         }
      }
   });
   it('games on but spending off: nothing (/play would send them back)', async () => {
      box.locale = 'en';
      const html = await dashboard(['base'], (w) => Object.assign(w, { on: { ...w.on, spend: false, hub: false } }));
      expect(html).not.toContain('play-entry-card');
   });
});

// Mounted: where "Play" and the Account row go, and the states that the static dashboard cannot show.
const mountWith = async (el: ReactElement, entry: Record<string, unknown> | null, presets = ['base']) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const summary = await api.summary();
   const base = entryFrom(summary, null);
   const client = new QueryClient();
   client.setQueryData(PANDESAL_KEYS.entry, base && entry ? { ...base, ...entry } : base);
   const host = document.createElement('div');
   document.body.appendChild(host);
   const root = createRoot(host);
   const Where = () => createElement('p', { 'data-where': useLocation().pathname });
   await act(async () => {
      root.render(
         createElement(
            QueryClientProvider,
            { client },
            createElement(
               PandesalApiProvider,
               { api },
               createElement(
                  MemoryRouter,
                  { initialEntries: ['/dashboard'] },
                  createElement(
                     Routes,
                     null,
                     createElement(Route, { path: '*', element: createElement('div', null, el, createElement(Where)) })
                  )
               )
            )
         )
      );
   });
   return {
      host,
      where: () => host.querySelector('[data-where]')?.getAttribute('data-where'),
      done: () => {
         act(() => root.unmount());
         host.remove();
      }
   };
};
const tap = async (el: Element | null | undefined) => {
   expect(el).toBeTruthy();
   await act(async () => {
      el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
   });
};

describe('where it goes', () => {
   it('games on: Play opens /play', async () => {
      box.locale = 'en';
      const m = await mountWith(createElement(PlayEntryCard), {});
      await tap(m.host.querySelector('[data-testid=play-entry-button]'));
      expect(m.where()).toBe('/play');
      m.done();
   });
   it('plays left not sent: the button, no count', async () => {
      box.locale = 'en';
      const m = await mountWith(createElement(PlayEntryCard), { playsLeft: null });
      expect(m.host.querySelector('[data-testid=play-entry-left]')).toBeNull();
      expect(m.host.querySelector('[data-testid=play-entry-button]')?.textContent).toBe('Play');
      m.done();
   });
   it('games off, hub on: Play opens the hub, no count', async () => {
      box.locale = 'en';
      const m = await mountWith(createElement(PlayEntryCard), { games: false, hub: true, playsLeft: 2 });
      expect(m.host.querySelector('[data-testid=play-entry-left]')).toBeNull();
      await tap(m.host.querySelector('[data-testid=play-entry-button]'));
      expect(m.where()).toBe('/while-you-wait');
      m.done();
   });
   it('Account: a quiet "Games" row (Filipino "Mga laro") to /play; to the hub with only the hub; nothing when off', async () => {
      box.locale = 'en';
      let m = await mountWith(createElement(GamesAccountRow), {});
      const row = m.host.querySelector('[data-testid=games-account-row]');
      expect(row?.textContent).toBe('Games›');
      expect(row?.className).not.toMatch(/6b55f7/);
      await tap(row);
      expect(m.where()).toBe('/play');
      m.done();
      box.locale = 'fil';
      m = await mountWith(createElement(GamesAccountRow), { games: false, hub: true });
      expect(m.host.querySelector('[data-testid=games-account-row]')?.textContent).toBe('Mga laro›');
      await tap(m.host.querySelector('[data-testid=games-account-row]'));
      expect(m.where()).toBe('/while-you-wait');
      m.done();
      for (const preset of ['off', 'broken']) {
         m = await mountWith(createElement('div', null, createElement(GamesAccountRow), createElement(PlayEntryCard)), {}, [preset]);
         expect(m.host.firstElementChild?.firstElementChild?.innerHTML).toBe('');
         m.done();
      }
   });
});
