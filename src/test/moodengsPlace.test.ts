import { act, createElement, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DashboardV2Hero from '@/views/dashboard-v2/components/DashboardV2Hero';
import { homeCopy } from '@/views/dashboard-v2/homeCopy';
import { SAMPLE_STATES } from '@/views/dashboard-v2/sampleStates';
import { createPandesalApi, readRoomBuy, readWardrobe } from '@/views/pandesal/api';
import { PANDESAL_KEYS, PandesalApiProvider } from '@/views/pandesal/apiContext';
import { entryFrom } from '@/views/pandesal/bakeryModel';
import { usePlaceDoor } from '@/views/pandesal/entry';
import { createMockPandesalApi, makeWorld, ROOM_PRICES } from '@/views/pandesal/mockApi';
import { useRoom } from '@/views/pandesal/Room';
import { ROOM_ART, roomPieceArt, roomRows, shortList, trophies } from '@/views/pandesal/roomModel';
import { type PandesalApi, ROOM_IDS, type RoomItem } from '@/views/pandesal/types';
import { WaitHubView } from '@/views/pandesal/WaitHubPage';

// Moodeng's place (2027-01-01): the door on the dashboard, her room with things Pandesal buys, and the trophies only
// on-time payments earn. Mock server only; sample numbers.

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));

const text = (html: string) =>
   html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();

const items = (owned: string[] = []): RoomItem[] => ROOM_IDS.map((id) => ({ id, price: ROOM_PRICES[id], owned: owned.includes(id) }));

describe('what the server sends', () => {
   const answer = (room?: unknown) => ({ ok: true, to_spend: 10, worn: null, items: [{ id: 'chef', price: 30, owned: false }], room });
   it('no room (an older server), or nothing readable in it: the state has no room', () => {
      for (const room of [undefined, null, 'x', [], [{ id: 'sofa', price: 5 }], [{ id: 'mat', price: 0 }]]) {
         const s = readWardrobe(answer(room));
         expect(s).not.toBeNull();
         expect(s).not.toHaveProperty('room');
      }
   });
   it('things the app has no picture of are left out; outfits and room things never mix', () => {
      const s = readWardrobe(
         answer([
            { id: 'mat', price: 8, owned: true },
            { id: 'sofa', price: 9 },
            { id: 'chef', price: 9 },
            { id: 'mat', price: 1 }
         ])
      );
      expect(s?.room).toEqual([{ id: 'mat', price: 8, owned: true }]);
      expect(s?.items.map((i) => i.id)).toEqual(['chef']);
   });
   it('a purchase goes through wardrobe_buy with the thing and the request key', async () => {
      const rpc = vi.fn(async () => ({ data: { ok: true, item: 'mat', price: 8, to_spend: 2, repeat: false }, error: null }));
      expect(await createPandesalApi(rpc).roomBuy('mat', 'k-1')).toEqual({ ok: true, item: 'mat', price: 8, spend: 2, repeat: false });
      expect(rpc).toHaveBeenCalledWith('wardrobe_buy', { p_item: 'mat', p_key: 'k-1' });
      expect(readRoomBuy({ ok: false, reason: 'short', need: 3 }, 'mat')).toEqual({ ok: false, reason: 'short', need: 3 });
      expect(readRoomBuy({}, 'mat')).toEqual({ ok: false, reason: 'error', need: null });
   });
});

describe('the list and the trophies', () => {
   it('can get / not enough / hers', () => {
      const rows = roomRows(items(['mat']), 12, 'en');
      expect(rows.slice(0, 4).map((r) => [r.title, r.state, r.line])).toEqual([
         ['Woven mat', 'owned', 'In her room'],
         ['Sampaguita in a jar', 'buy', null],
         ['House plant', 'buy', null],
         ['Curtains', 'short', '3 more to go']
      ]);
      expect(roomRows(items(['mat']), 12, 'fil')[0]).toMatchObject({ title: 'Banig', line: 'Nasa kwarto na niya' });
   });
   it('the short list is the three cheapest things that are not hers yet', () => {
      expect(shortList(items())).toEqual(['mat', 'sampaguita', 'plant']);
      expect(shortList(items(['mat', 'plant']))).toEqual(['sampaguita', 'curtains', 'fan']);
      expect(shortList(items([...ROOM_IDS]))).toEqual([]);
   });
   it('trophies: every earned one, then only the next', () => {
      const at = (best: number) => trophies(best, 'en').map((t) => `${t.step}${t.earned ? '' : '?'}`);
      expect(at(0)).toEqual(['1?']);
      expect(at(2)).toEqual(['1', '3?']);
      expect(at(5)).toEqual(['1', '3', '5', '10?']);
      expect(at(12)).toEqual(['1', '3', '5', '10']);
   });
   it('every picture is in the app: no thing over 15 KB, all 22 under 210 KB (only what is hers is loaded in the room)', () => {
      const file = (src: string) => `public${src}`;
      const pics = [...new Set(ROOM_IDS.flatMap((id) => [ROOM_ART(id), roomPieceArt(id)]))].map(file);
      for (const f of [...pics, ...trophies(10, 'en').map((t) => file(t.art)), file(ROOM_ART('bg'))]) expect(existsSync(f), f).toBe(true);
      for (const f of pics) expect(statSync(f).size, f).toBeLessThanOrEqual(15 * 1024);
      expect(pics.reduce((n, f) => n + statSync(f).size, 0)).toBeLessThan(210 * 1024);
      expect(statSync(file(ROOM_ART('bg'))).size).toBeLessThan(100 * 1024);
   });
   it("the dashboard's way in pulls in no room code or picture", () => {
      expect(readFileSync('src/views/pandesal/entry.tsx', 'utf8')).not.toMatch(/pandesal\/Room|roomModel|pandesal\.css/);
   });
});

describe('the door on the dashboard', () => {
   const Hero = () =>
      createElement(DashboardV2Hero, {
         model: SAMPLE_STATES.verified,
         copy: homeCopy(box.locale),
         showRealAvatar: false,
         door: usePlaceDoor(),
         tiersOpen: false,
         onTiersOpenChange: () => undefined
      });
   const hero = async (...presets: string[]) => {
      const world = makeWorld('base');
      if (presets.includes('hub-off')) world.on = { ...world.on, hub: false };
      if (presets.includes('broken')) world.broken = true;
      const api = createMockPandesalApi(world);
      const client = new QueryClient();
      client.setQueryData(PANDESAL_KEYS.entry, world.broken ? null : entryFrom(await api.summary(), null));
      return renderToStaticMarkup(
         createElement(
            QueryClientProvider,
            { client },
            createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(Hero)))
         )
      );
   };
   it('hub on: Moodeng is one link to her place, named in both languages', async () => {
      for (const [locale, label] of [
         ['en', 'Visit Moodeng'],
         ['fil', 'Bisitahin si Moodeng']
      ] as const) {
         box.locale = locale;
         const html = await hero();
         expect(html.match(/<a[^>]*data-testid="place-door"[^>]*>/g)).toHaveLength(1);
         expect(html).toMatch(/<a[^>]*href="\/while-you-wait"/);
         expect(text(html)).toContain(label);
         expect(html).not.toContain('Pet your Moodeng');
      }
   });
   it('hub off or the read failed: she is petted, no door', async () => {
      box.locale = 'en';
      for (const p of ['hub-off', 'broken']) {
         const html = await hero(p);
         expect(html).not.toContain('place-door');
         expect(html).toContain('Pet your Moodeng');
      }
   });
});

describe('her place, mounted', () => {
   let host: HTMLDivElement;
   let root: ReturnType<typeof createRoot>;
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
   const flush = async () => {
      for (let i = 0; i < 8; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
   };
   const Place = ({ best }: { best: number | null }) => {
      const { pending, room } = useRoom();
      return createElement(WaitHubView, { phpRate: 58.5, room, roomPending: pending, bestStreak: best }) as ReactElement;
   };
   const mount = async (presets: string[], best: number | null = 0, change?: (api: PandesalApi) => Partial<PandesalApi>) => {
      const world = makeWorld(...presets);
      const mock = createMockPandesalApi(world);
      const api = { ...mock, ...change?.(mock) };
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      await act(async () => {
         root.render(
            createElement(
               QueryClientProvider,
               { client },
               createElement(PandesalApiProvider, { api }, createElement(MemoryRouter, null, createElement(Place, { best })))
            )
         );
      });
      await flush();
      return world;
   };
   const tap = async (sel: string) => {
      const el = host.querySelector(sel);
      expect(el, sel).toBeTruthy();
      await act(async () => {
         el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      await flush();
   };
   const pieces = () => [...host.querySelectorAll('[data-piece]')].map((e) => e.getAttribute('data-piece'));

   it('a server without the room: the hub as before, no list, no trophies', async () => {
      const w = await mount(['wardrobe'], 5);
      expect(host.querySelector('[data-hubhome]')).toBeTruthy();
      expect(host.querySelector('[data-room],[data-roomlist],[data-trophies]')).toBeNull();
      expect(host.querySelector('[data-feet]')).toBeTruthy();
      expect(w.events.some((e) => e.kind.startsWith('room_'))).toBe(false);
   });
   it('a slow read of her room holds nothing up: the page is there, her things come into the painted room', async () => {
      let answer: () => void = () => {};
      const wait = new Promise<void>((r) => {
         answer = r;
      });
      const w = await mount(['room'], 0, (api) => ({ wardrobe: () => wait.then(() => api.wardrobe()) }));
      expect(host.querySelector('[data-room] .room-bg')).toBeTruthy();
      expect(host.querySelector('[data-testid=hub-feed]')).toBeTruthy();
      expect(host.querySelector('[data-tile=bakery]')).toBeTruthy();
      expect(host.querySelector('[data-roomwait]')).toBeTruthy();
      expect(host.querySelector('[data-roomlist]')).toBeNull();
      expect(w.events.some((e) => e.kind.startsWith('room_'))).toBe(false);
      const scene = host.querySelector('[data-room]');
      answer();
      await flush();
      expect(host.querySelector('[data-room]')).toBe(scene);
      expect(host.querySelector('[data-roomwait]')).toBeNull();
      expect(host.querySelector('[data-roomlist]')).toBeTruthy();
   });
   it('everything the hub offered is still there, plus the races and her wardrobe', async () => {
      const w = await mount(['room']);
      const tiles = [...host.querySelectorAll('[data-tile]')].map((e) => e.getAttribute('data-tile'));
      // (the days she played are the strip in the daily card; that page opens from its list)
      expect(tiles).toEqual(['races', 'wardrobe', 'jar', 'quiz', 'board', 'bakery']);
      expect(host.querySelector('[data-feet]')).toBeNull();
      expect(host.querySelector('[data-testid=hub-feed]')).toBeTruthy();
      expect(pieces()).toEqual([]);
      expect(w.events.filter((e) => e.kind === 'room_open')).toEqual([{ kind: 'room_open', count: 0 }]);
   });
   it('Get it, then yes: paid once, it stands in the room, she says thank you', async () => {
      const w = await mount(['room']);
      await tap('[data-roomrow=mat] .rl-get');
      expect(host.querySelector('[data-roomrow=mat]')?.textContent).toContain('Get the woven mat for 8 Pandesal?');
      expect(w.spend).toBe(42);
      await tap('[data-testid=room-yes]');
      expect(w.spend).toBe(34);
      expect(pieces()).toEqual(['mat']);
      // (it waits for the room to be in view, then drops into its place)
      for (let i = 0; i < 60 && !host.querySelector('[data-piece=mat].in'); i++)
         await act(async () => void (await new Promise((ok) => setTimeout(ok, 50))));
      expect(host.querySelector('[data-room]')?.textContent).toContain('Thank you! Look at my room.');
      expect(host.querySelector('[data-roomrow=mat]')?.getAttribute('data-state')).toBe('owned');
      expect(host.querySelector('[data-roomspend]')?.textContent).toBe('Pandesal to spend: 34');
      expect(w.events.filter((e) => /^room_(pick|buy)$/.test(e.kind))).toEqual([
         { kind: 'room_pick', item: 'mat' },
         { kind: 'room_buy', item: 'mat', ok: true, reason: null }
      ]);
   });
   it('a lost answer: the second tap sends the same key and is never charged twice', async () => {
      const keys: string[] = [];
      const w = await mount(['room'], 0, (mock) => ({
         roomBuy: async (item, key) => {
            keys.push(key);
            const r = await mock.roomBuy(item, key);
            return keys.length === 1 ? { ok: false, reason: 'error', need: null } : r;
         }
      }));
      await tap('[data-roomrow=mat] .rl-get');
      await tap('[data-testid=room-yes]');
      expect(host.querySelector('[data-roomrow=mat]')?.textContent).toContain('That did not work. Tap again.');
      await tap('[data-testid=room-yes]');
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(w.spend).toBe(34);
      expect(pieces()).toEqual(['mat']);
   });
   it('the balance moved elsewhere: a clear "more to go", nothing taken', async () => {
      const w = await mount(['room']);
      w.spend = 5;
      await tap('[data-roomrow=mat] .rl-get');
      await tap('[data-testid=room-yes]');
      expect(host.querySelector('[data-roomlist] [role=status]')?.textContent).toBe('3 more to go');
      expect(w.spend).toBe(5);
      expect(pieces()).toEqual([]);
   });
   it('trophies: earned ones stand in the room and on the shelf, the next is faint with how to earn it, none can be bought', async () => {
      await mount(['furnished'], 3);
      const t = host.querySelector('[data-trophies]');
      expect(
         [...(t?.querySelectorAll('[data-trophy]') ?? [])].map((e) => [e.getAttribute('data-trophy'), e.hasAttribute('data-earned')])
      ).toEqual([
         ['1', true],
         ['3', true],
         ['5', false]
      ]);
      expect(t?.textContent).toContain('Pay on time to earn this');
      expect(t?.querySelector('button')).toBeNull();
      expect(host.querySelectorAll('.room-shelf img')).toHaveLength(2);
      expect(pieces()).toEqual(['mat', 'plant', 'curtains']);
   });
   it('the on-time count is not known: no trophies are drawn, never a wrong "first"', async () => {
      await mount(['room'], null);
      expect(host.querySelector('[data-trophies],.room-shelf')).toBeNull();
   });
});
