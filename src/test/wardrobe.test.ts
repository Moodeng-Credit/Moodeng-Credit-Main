import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ToastProvider } from '@/components/ToastSystem/contexts/ToastContext';

import { store } from '@/store/store';
import { bakeryPageHtml } from '@/test/bakeryClarity.render';
import '@/test/showRaiseAmounts';
import { withoutSlots } from '@/test/withoutSlots';
import DashboardV2 from '@/views/dashboard-v2/DashboardV2';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { readWardrobe, readWardrobeBuy, readWardrobeWear } from '@/views/pandesal/api';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import BakeryPage, { BakeryView } from '@/views/pandesal/BakeryPage';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import type { WardrobeState } from '@/views/pandesal/types';
import { wardrobeCards, wornOutfit } from '@/views/pandesal/wardrobe';

// Moodeng's wardrobe (switch 'wardrobe', 20261201203000): outfits bought with "to spend", never the limit.
// Switch off: the bakery and the dashboard are byte-for-byte origin/staging (fixtures captured on the untouched
// base tree before any wardrobe edit). Mock server only; sample numbers.

const box = vi.hoisted(() => {
   process.env.TZ = 'Asia/Bangkok';
   vi.useFakeTimers({ now: new Date('2026-12-01T05:00:00Z'), toFake: ['Date'] });
   return { locale: 'en' as 'en' | 'fil' };
});
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/lib/previewHost', () => ({ isPreviewHost: () => false }));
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

const FIX = 'src/test/fixtures/wardrobe-off/';
const CAPTURE = process.env.CAPTURE === '1';

/**
 * The dashboard with its reads answered; `wardrobe` = also answer my_wardrobe (as the app would after its fetch). The hub
 * is off here: with it on, Moodeng is the door to her place (since 2027-01-01, src/test/moodengsPlace.test.ts).
 */
const dashboard = async (presets: string[], wardrobe = false) => {
   const world = makeWorld(...presets);
   world.on = { ...world.on, hub: false };
   const api = createMockPandesalApi(world);
   const client = new QueryClient();
   const summary = await api.summary();
   const entry = entryFrom(summary, summary?.on.bakery ? await api.bakery() : null);
   client.setQueryData(PANDESAL_KEYS.entry, entry);
   if (wardrobe) client.setQueryData(PANDESAL_KEYS.wardrobe, await api.wardrobe());
   const inner = createElement(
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
   );
   return withoutSlots(renderToStaticMarkup(createElement(Provider, { store, children: inner })));
};

/** The bakery page with every read answered, my_wardrobe included. */
const bakeryWithWardrobe = async (...presets: string[]) => {
   const api = createMockPandesalApi(makeWorld(...presets));
   const client = new QueryClient();
   client.setQueryData(PANDESAL_KEYS.summary, await api.summary());
   client.setQueryData(PANDESAL_KEYS.shelf, await api.bakery());
   client.setQueryData(PANDESAL_KEYS.wardrobe, await api.wardrobe());
   return renderToStaticMarkup(
      createElement(
         QueryClientProvider,
         { client },
         createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(BakeryPage)))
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
const fixture = (name: string) => readFileSync(FIX + name, 'utf8');

// Fixtures captured from the untouched origin/staging tree (CAPTURE=1, before any wardrobe edit); the two dashboard-base
// ones once more when the home was redrawn on purpose ("credit line dial", 2026-12-22). Never re-capture to make a red
// test green.
describe('wardrobe switch off: bakery and dashboard are exactly the base branch', () => {
   for (const locale of ['en', 'fil'] as const) {
      for (const preset of ['base', 'rich', 'owner']) {
         it(`bakery ${preset} (${locale})`, async () => {
            box.locale = locale;
            check(`bakery-${preset}-${locale}.html`, await bakeryPageHtml(preset));
         });
         it(`bakery ${preset} with my_wardrobe answered "off" (${locale})`, async () => {
            box.locale = locale;
            expect(await bakeryWithWardrobe(preset)).toBe(fixture(`bakery-${preset}-${locale}.html`));
         });
      }
      it(`dashboard, bakery on (${locale})`, async () => {
         box.locale = locale;
         check(`dashboard-base-${locale}.html`, await dashboard(['base']));
      });
      it(`dashboard with my_wardrobe answered "off" (${locale})`, async () => {
         box.locale = locale;
         expect(await dashboard(['base'], true)).toBe(fixture(`dashboard-base-${locale}.html`));
      });
      it(`wardrobe on but spending off: nothing either (${locale})`, async () => {
         box.locale = locale;
         const api = createMockPandesalApi(makeWorld('dressed', 'off'));
         expect(await api.wardrobe()).toBeNull();
      });
   }
   it('wardrobe on, nothing worn: the dashboard is still the base branch', async () => {
      box.locale = 'en';
      expect(await dashboard(['base', 'wardrobe'], true)).toBe(fixture('dashboard-base-en.html'));
   });
});

describe('the server answers, read defensively', () => {
   const ok = (over: Record<string, unknown> = {}) => ({
      ok: true,
      to_spend: 42,
      worn: 'chef',
      items: [
         { id: 'salakot', price: 20, owned: true, worn: false },
         { id: 'chef', price: 30, owned: true, worn: true },
         { id: 'tiara', price: 10, owned: false, worn: false }
      ],
      ...over
   });
   it('off / garbage / no items = null (hidden)', () => {
      expect(readWardrobe({ ok: false, reason: 'off' })).toBeNull();
      expect(readWardrobe(null)).toBeNull();
      expect(readWardrobe('x')).toBeNull();
      expect(readWardrobe(ok({ items: [] }))).toBeNull();
      expect(readWardrobe(ok({ to_spend: 'abc' }))).toBeNull();
   });
   it('an item the app has no art for is left out; worn only if owned', () => {
      const s = readWardrobe(ok()) as WardrobeState;
      expect(s.items.map((i) => i.id)).toEqual(['salakot', 'chef']);
      expect(s.worn).toBe('chef');
      expect(readWardrobe(ok({ worn: 'gradcap' }))?.worn).toBeNull();
      expect(readWardrobe(ok({ worn: 'tiara' }))?.worn).toBeNull();
   });
   it('buy and wear answers', () => {
      expect(readWardrobeBuy({ ok: true, item: 'crown', price: 25, to_spend: 17, repeat: false }, 'crown')).toEqual({
         ok: true,
         item: 'crown',
         price: 25,
         spend: 17,
         repeat: false
      });
      expect(readWardrobeBuy({ ok: false, reason: 'short', need: 8 }, 'crown')).toEqual({ ok: false, reason: 'short', need: 8 });
      expect(readWardrobeBuy({ ok: false, reason: 'weird' }, 'crown')).toEqual({ ok: false, reason: 'error', need: null });
      expect(readWardrobeWear({ ok: true, worn: null })).toEqual({ ok: true, worn: null });
      expect(readWardrobeWear({ ok: false, reason: 'not_owned' })).toEqual({ ok: false, reason: 'not_owned' });
   });
});

describe('shelf states', () => {
   const state = async (...p: string[]) => (await createMockPandesalApi(makeWorld(...p)).wardrobe()) as WardrobeState;
   it('42 to spend, nothing owned: six to get, two short with how far to go', async () => {
      const cards = wardrobeCards(await state('wardrobe'), 'en');
      expect(cards.map((c) => [c.id, c.state, c.price, c.button, c.line])).toEqual([
         ['salakot', 'buy', 20, 'Get', null],
         ['jeepney', 'buy', 25, 'Get', null],
         ['crown', 'buy', 25, 'Get', null],
         ['chef', 'buy', 30, 'Get', null],
         ['raincoat', 'buy', 35, 'Get', null],
         ['jersey', 'buy', 40, 'Get', null],
         ['barong', 'short', 50, null, '8 more to go'],
         ['gradcap', 'short', 60, null, '18 more to go']
      ]);
   });
   it('owned: no price; the worn one says Wearing and has no button; the other owned one says Wear', async () => {
      const cards = wardrobeCards(await state('dressed'), 'en');
      expect(cards.find((c) => c.id === 'chef')).toMatchObject({ state: 'worn', price: null, button: null, line: 'Wearing' });
      expect(cards.find((c) => c.id === 'salakot')).toMatchObject({ state: 'wear', price: null, button: 'Wear', line: null });
   });
   it('Filipino', async () => {
      const cards = wardrobeCards(await state('dressed'), 'fil');
      expect(cards.find((c) => c.id === 'chef')).toMatchObject({ title: 'Sombrero ng panadero', line: 'Suot niya' });
      expect(cards.find((c) => c.id === 'salakot')?.button).toBe('Isuot');
   });
   it('the hero art: the worn outfit, else null', async () => {
      expect(wornOutfit(await state('dressed'), 'en')).toEqual({ src: '/wardrobe/chef.webp', alt: "Moodeng wearing the baker's hat" });
      expect(wornOutfit(await state('wardrobe'), 'en')).toBeNull();
      expect(wornOutfit(null, 'en')).toBeNull();
   });
   it('the bakery page shows the shelf: 8 cards, at most one purple button each, "No outfit" while dressed', async () => {
      box.locale = 'en';
      const html = await bakeryWithWardrobe('dressed');
      const cards =
         html.match(/<div class="plank w-card[^]*?(?=<div class="plank w-card|<\/div><\/div><button|<\/div><\/div><\/section>)/g) ?? [];
      expect(cards).toHaveLength(8);
      for (const c of cards) expect((c.match(/class="go"/g) ?? []).length).toBeLessThanOrEqual(1);
      expect(html).toContain('Moodeng&#x27;s wardrobe');
      expect(html).toContain('Your limit stays the same.');
      expect(html).toContain('data-testid="wardrobe-none"');
      expect(html).not.toMatch(/\b(bet|gamble|jackpot|win money)\b/i);
   });
   it('the dashboard hero wears the outfit (same box), only on their own Moodeng', async () => {
      box.locale = 'en';
      const html = await dashboard(['base', 'dressed'], true);
      expect(html).toContain('src="/wardrobe/chef.webp"');
      expect(html).toContain('alt="Moodeng wearing the baker&#x27;s hat"');
      // Everything else is the base branch's: swap the art and its words back and the page is the fixture.
      expect(
         html
            .replaceAll('/wardrobe/chef.webp', '/dashboard-v2/moodeng-rookie-2.webp')
            .replace('alt="Moodeng wearing the baker&#x27;s hat"', 'alt="Rookie Moodeng"')
      ).toBe(fixture('dashboard-base-en.html'));
   });
});

describe('buying and wearing (mock server)', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
   let log: string[];
   const flush = async () => {
      for (let i = 0; i < 6; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };
   const mount = async (...presets: string[]) => {
      log = [];
      const world = makeWorld(...presets);
      const api = createMockPandesalApi(world, { log });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(BakeryView)))
            )
         );
      });
      await flush();
      return { world, client };
   };
   const click = async (el: Element | null) => {
      expect(el).not.toBeNull();
      await act(async () => {
         el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
   };
   const $ = (sel: string) => host.querySelector(sel);
   beforeEach(() => {
      box.locale = 'en';
      host = document.createElement('div');
      document.body.appendChild(host);
      root = createRoot(host);
   });
   afterEach(() => {
      act(() => root.unmount());
      host.remove();
   });

   it('switch off: no wardrobe section at all', async () => {
      await mount('base');
      expect($('[data-wardrobe]')).toBeNull();
      expect(log).toContain('my_wardrobe');
   });
   it('get → confirm (says the limit stays) → yes → "It\'s yours!" → wear it now → worn; basket drops by the price', async () => {
      const { world, client } = await mount('wardrobe');
      expect($('[data-spend]')?.textContent).toBe('42');
      await click($('[data-ward=salakot] [data-wbtn=buy]'));
      expect($('[data-wq]')?.textContent).toBe('Get the salakot for 20 Pandesal?');
      expect($('[data-wask]')?.textContent).toContain('Your limit stays the same.');
      expect(log.filter((f) => f === 'wardrobe_buy')).toHaveLength(0);
      const yes = $('[data-testid=wardrobe-yes]');
      await act(async () => {
         yes?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
         yes?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
      expect(log.filter((f) => f === 'wardrobe_buy')).toHaveLength(1);
      expect(world.spend).toBe(22);
      expect(world.limit).toBe(15);
      expect($('[data-spend]')?.textContent).toBe('22');
      expect($('[data-wask]')?.textContent).toContain("It's yours!");
      await click($('[data-testid=wardrobe-wear-now]'));
      expect(world.wardrobe.worn).toBe('salakot');
      expect($('[data-ward=salakot]')?.getAttribute('data-state')).toBe('worn');
      expect((client.getQueryData(PANDESAL_KEYS.wardrobe) as WardrobeState).worn).toBe('salakot');
   });
   it('back from the confirm takes nothing', async () => {
      const { world } = await mount('wardrobe');
      await click($('[data-ward=chef] [data-wbtn=buy]'));
      await click([...host.querySelectorAll('[data-wask] .lnk')].at(-1) ?? null);
      expect($('[data-wask]')).toBeNull();
      expect(world.spend).toBe(42);
      expect(log).not.toContain('wardrobe_buy');
   });
   it('switch outfit and "No outfit"', async () => {
      const { world } = await mount('dressed');
      await click($('[data-ward=salakot] [data-wbtn=wear]'));
      expect(world.wardrobe.worn).toBe('salakot');
      expect($('[data-ward=chef]')?.getAttribute('data-state')).toBe('wear');
      await click($('[data-testid=wardrobe-none]'));
      expect(world.wardrobe.worn).toBeNull();
      expect($('[data-testid=wardrobe-none]')).toBeNull();
      expect(host.querySelectorAll('[data-state=worn]')).toHaveLength(0);
   });
   it('short: the card says how far to go, no button', async () => {
      await mount('wardrobe');
      expect($('[data-ward=gradcap]')?.textContent).toContain('18 more to go');
      expect($('[data-ward=gradcap] .go')).toBeNull();
   });
});
