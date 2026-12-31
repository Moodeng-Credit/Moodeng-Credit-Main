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
import '@/test/showRaiseAmounts';
import { withoutSlots } from '@/test/withoutSlots';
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
// Static render of `el` with the Pandesal reads already answered (my_pandesal; today_state too when `today`).
// `wardrobe`: my_wardrobe answered too (the dressed hero).
const render = async (el: ReactElement, presets: string[], tweak?: Tweak, today = false, wardrobe = false) => {
   const world = makeWorld(...presets);
   tweak?.(world);
   const api = createMockPandesalApi(world);
   const client = new QueryClient();
   if (presets.length) {
      const summary = await api.summary();
      client.setQueryData(PANDESAL_KEYS.entry, entryFrom(summary, summary?.on.bakery ? await api.bakery() : null));
      if (today && api.today) client.setQueryData(PANDESAL_KEYS.today, await api.today());
      if (wardrobe) client.setQueryData(PANDESAL_KEYS.wardrobe, await api.wardrobe());
   }
   const html = renderToStaticMarkup(
      createElement(
         Provider,
         { store },
         createElement(
            QueryClientProvider,
            { client },
            createElement(
               PandesalApiProvider,
               { api },
               createElement(MemoryRouter, { initialEntries: ['/dashboard'] }, createElement(ToastProvider, null, el))
            )
         )
      )
   );
   return withoutSlots(html);
};
const dashboard = (presets: string[], tweak?: Tweak, today = false, wardrobe = false) =>
   render(createElement(DashboardV2) as ReactElement, presets, tweak, today, wardrobe);
/** The Play card on its own (since the daily loop the dashboard no longer shows it: the Today card carries Play). */
const playCard = (presets: string[], tweak?: Tweak) => render(createElement(PlayEntryCard), presets, tweak);

const check = (name: string, markup: string) => {
   if (CAPTURE) {
      mkdirSync(FIX, { recursive: true });
      writeFileSync(FIX + name, markup);
      return;
   }
   expect(markup).toBe(readFileSync(FIX + name, 'utf8'));
};

const gamesHubOff: Tweak = (w) => Object.assign(w, { on: { ...w.on, games: false, hub: false } });

// Fixtures captured from the untouched origin/staging tree (CAPTURE=1, before any edit), and once more when the home was
// redrawn on purpose ("credit line dial", 2026-12-22). Never re-capture to make a red test green.
describe('switch off: the dashboard is exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      it(`everything off (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-off-${locale}.html`, await dashboard(['off']));
      });
      // Vouchers ended 2026-12-03: until the read answers (or when it fails) the dashboard says Pandesal, never
      // "₱50 food" (2026-12-15).
      it(`still loading or read failed: Pandesal words, no food voucher (${locale})`, async () => {
         box.locale = locale;
         const loading = await dashboard([]);
         // The next on-time payment's reward, on the milestones row.
         expect(text(loading)).toContain('→ Pandesal');
         expect(loading).not.toMatch(/₱\d+ food|food voucher/);
         expect(await dashboard(['broken'])).toBe(loading);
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
const BANNED = /\b(bets?|betting|gambl\w*|jackpots?|cashback|win money|loans?|utang|pera|money|\$|₱|USDC)\b|[$₱]/i;
const setLeft =
   (n: number): Tweak =>
   (w) =>
      Object.assign(w, { play: { ...w.play, left: n } });

describe('switch on: ONE Play on the dashboard, and it is the Today card', () => {
   it('no Play card on the dashboard: before today_state is read it is exactly the base dashboard (hub off: no door)', async () => {
      box.locale = 'en';
      const on = await dashboard(['base'], (w) => Object.assign(w, { on: { ...w.on, hub: false } }));
      expect(on).not.toContain('play-entry-card');
      expect(on).not.toContain('today-card');
      expect(on).toBe(readFileSync(FIX + 'dashboard-games-off-en.html', 'utf8'));
   });
   it('with today_state: the Today card is drawn, carries Play, and is the only Play entry', async () => {
      for (const locale of ['en', 'fil'] as const) {
         box.locale = locale;
         const on = await dashboard(['base'], undefined, true);
         expect(on.match(/data-testid="today-card"/g), locale).toHaveLength(1);
         expect(on, locale).toContain('data-testid="today-item-play"');
         expect(on, locale).not.toContain('play-entry-card');
         expect(on, locale).not.toContain('play-entry-button');
      }
   });
   it('with the wardrobe: the dressed hero and the Today card are both on the dashboard (hero first)', async () => {
      box.locale = 'en';
      const on = await dashboard(['base', 'dressed'], undefined, true, true);
      expect(on).toContain('src="/wardrobe/chef.webp"');
      expect(on.match(/data-testid="today-card"/g)).toHaveLength(1);
      expect(on).toContain('data-testid="today-item-play"');
      expect(on).not.toContain('play-entry-card');
      expect(on.indexOf('src="/wardrobe/chef.webp"')).toBeLessThan(on.indexOf('data-testid="today-card"'));
   });
   it('games on but spending off: no Today card and no Play card', async () => {
      box.locale = 'en';
      const html = await dashboard(['base'], (w) => Object.assign(w, { on: { ...w.on, spend: false, hub: false } }), true);
      expect(html).not.toContain('play-entry-card');
      expect(html).not.toContain('today-card');
   });
});

describe('the Play card itself (no longer on the dashboard; the component is kept)', () => {
   it('English: title, line, plays left, ONE purple "Play" to /play, Moodeng art', async () => {
      box.locale = 'en';
      const card = (await playCard(['base'])).match(CARD_RE)?.[0] ?? '';
      expect(text(card)).toBe("Play & earn Pandesal Race Moodeng's friends. Win Pandesal for your Moodeng. 3 plays left today Play");
      expect(card.match(/bg-\[#6b55f7\]/g)).toHaveLength(1);
      expect(card).toContain('src="/tansan/h-dance.webp"');
      expect(card).not.toMatch(/gold|#f5b|#ffd34d/i);
   });
   it('Filipino (draft, native check)', async () => {
      box.locale = 'fil';
      const card = (await playCard(['base'])).match(CARD_RE)?.[0] ?? '';
      expect(text(card)).toBe(
         'Maglaro at kumita ng Pandesal Makipagkarera sa mga kaibigan ni Moodeng. Manalo ng Pandesal para sa Moodeng mo. 3 laro pa ngayong araw Maglaro'
      );
   });
   it('plays left: 1 = singular; 0 = "Come back tomorrow" with no button', async () => {
      box.locale = 'en';
      const one = (await playCard(['base'], setLeft(1))).match(CARD_RE)?.[0] ?? '';
      expect(text(one)).toContain('1 play left today Play');
      const none = (await playCard(['base'], setLeft(0))).match(CARD_RE)?.[0] ?? '';
      expect(text(none)).toBe("Play & earn Pandesal Race Moodeng's friends. Win Pandesal for your Moodeng. Come back tomorrow");
      expect(none).not.toContain('<button');
      box.locale = 'fil';
      const noneFil = (await playCard(['base'], setLeft(0))).match(CARD_RE)?.[0] ?? '';
      expect(text(noneFil)).toContain('Balik ka bukas');
      expect(noneFil).not.toContain('<button');
   });
   it('no forbidden words, nothing about loans or money, in either language and any state', async () => {
      for (const locale of ['en', 'fil'] as const) {
         box.locale = locale;
         for (const n of [0, 1, 3]) {
            const card = (await playCard(['base'], setLeft(n))).match(CARD_RE)?.[0] ?? '';
            expect(card, `${locale} ${n}`).not.toBe('');
            expect(text(card), `${locale} ${n}`).not.toMatch(BANNED);
         }
      }
   });
   it('games on but spending off: nothing (/play would send them back)', async () => {
      box.locale = 'en';
      const html = await playCard(['base'], (w) => Object.assign(w, { on: { ...w.on, spend: false, hub: false } }));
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
   it('Account: a quiet "Games" row (Filipino "Mga laro") to Moodeng\'s place with the hub on, else to /play; nothing when off', async () => {
      box.locale = 'en';
      let m = await mountWith(createElement(GamesAccountRow), { hub: false });
      const row = m.host.querySelector('[data-testid=games-account-row]');
      expect(row?.textContent).toBe('Games›');
      expect(row?.className).not.toMatch(/6b55f7/);
      await tap(row);
      expect(m.where()).toBe('/play');
      m.done();
      m = await mountWith(createElement(GamesAccountRow), { games: true, hub: true });
      await tap(m.host.querySelector('[data-testid=games-account-row]'));
      expect(m.where()).toBe('/while-you-wait');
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
