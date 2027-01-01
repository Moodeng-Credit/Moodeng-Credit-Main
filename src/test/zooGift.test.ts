// The zoo gift: what the server sends and what is made of it, the line on the way, the card that comes once, the keepsake that
// opens it again, and the team's list. Mock server only; made-up people.
import { act, createElement as h, type ReactElement } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import ZooGiftsSection from '@/app/admin/ZooGiftsSection';
import { createPandesalApi, readZooGift } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { createMockPandesalApi, makeWorld } from '@/views/pandesal/mockApi';
import { TrophyShelf } from '@/views/pandesal/Room';
import type { PandesalApi, ZooGift } from '@/views/pandesal/types';
import { ZOO_STRINGS } from '@/views/pandesal/zoo/strings';
import { useZooGift } from '@/views/pandesal/zoo/useZooGift';
import { ZooArrival } from '@/views/pandesal/zoo/ZooCardLazy';
import { onTheWay } from '@/views/pandesal/zoo/ZooShelf';

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil', rpc: vi.fn() }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
vi.mock('@/app/admin/adminSupabase', () => ({ logAdminAction: vi.fn(async () => undefined) }));
vi.mock('@/lib/supabase/client', async (orig) => ({ ...(await orig<object>()), getSupabaseBrowserClient: () => ({ rpc: box.rpc }) }));

const gift = (change: Partial<NonNullable<ZooGift['newest']>> = {}) => ({
   step: 1,
   status: 'owed',
   seen: false,
   usd: 5,
   name: 'Bituin',
   ...change
});
const answer = (change: Record<string, unknown> = {}) => ({
   ok: true,
   on: true,
   every: 5,
   current: 5,
   to_go: 5,
   gifts: 1,
   newest: gift(),
   ...change
});
const zoo = (change: Record<string, unknown> = {}) => readZooGift(answer(change)) as ZooGift;

let root: ReturnType<typeof createRoot> | null = null;
const settle = () => act(async () => void (await new Promise((ok) => setTimeout(ok, 30))));
const show = async (el: ReactElement, api: PandesalApi = createMockPandesalApi(makeWorld('base'))) => {
   const at = document.body.appendChild(document.createElement('div'));
   root = createRoot(at);
   await act(async () =>
      root?.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(PandesalApiProvider, { api }, el))))
   );
   await settle();
};
const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const card = () => q('[data-testid=zoo-card]');
const click = async (sel: string) => {
   await act(async () => q(sel)?.click());
   await settle();
};

// (the card is a file of its own: loaded once here, so no test waits for it)
beforeAll(async () => void (await import('@/views/pandesal/zoo/ZooCard')));
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   box.locale = 'en';
   box.rpc.mockReset();
});
afterEach(async () => {
   await act(async () => root?.unmount());
   root = null;
   document.body.innerHTML = '';
   vi.restoreAllMocks();
});

describe('what the server sends', () => {
   it('off, too fast and unreadable are nothing', () => {
      for (const raw of [null, {}, { ok: false, on: false, reason: 'off' }, { ok: false, on: true, reason: 'too_fast' }, { ok: true }])
         expect(readZooGift(raw)).toBeNull();
   });
   it('a gift, with and without a name', () => {
      expect(zoo()).toEqual({ every: 5, current: 5, toGo: 5, gifts: 1, newest: gift() });
      expect(zoo({ newest: gift({ name: null }) }).newest?.name).toBeNull();
      expect(zoo({ gifts: 0, newest: null }).newest).toBeNull();
   });
   it('asks the two functions by name', async () => {
      const rpc = vi.fn(async () => ({ data: { ok: true }, error: null }));
      await createPandesalApi(rpc).zooGift?.();
      expect(await createPandesalApi(rpc).zooGiftSeen?.()).toBe(true);
      expect(rpc.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['my_zoo_gift', 'zoo_gift_seen']);
   });
   it('the switch is off in the migration, and nothing is hung on a loan', () => {
      const f = readdirSync('supabase/migrations').find((n) => n.endsWith('_zoo_gift.sql'));
      const sql = readFileSync(`supabase/migrations/${f}`, 'utf8').replace(/^\s*--.*$/gm, '');
      expect(sql).toContain("('zoo_gift', 'off')");
      expect(sql).not.toMatch(/create (or replace )?trigger|public\.loans|pandesal_ledger/i);
   });
});

describe('the words', () => {
   it('both languages, the same blanks, no number written in, nothing about limits or fees', () => {
      const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
      for (const [k, v] of Object.entries(ZOO_STRINGS)) {
         expect(holes(v.fil), k).toEqual(holes(v.en));
         for (const s of [v.en, v.fil]) expect(s, k).not.toMatch(/\d|limit|\bfees?\b|score|khao/i);
      }
   });
   it('the pictures are there and small', () => {
      expect(statSync('public/pandesal/zoo-card.webp').size).toBeLessThan(120 * 1024);
      expect(statSync('public/pandesal/zoo-card-s.webp').size).toBeLessThan(10 * 1024);
   });
});

describe('on the trophy shelf', () => {
   const shelf = (z: ZooGift | null, lang: 'en' | 'fil' = 'en') => show(h(TrophyShelf, { lang, best: 3, zoo: z }));
   it('the count on the way: of the next five, and nothing at 0 or just after a gift', () => {
      const at = (current: number, to_go: number) => onTheWay(zoo({ current, to_go }));
      expect([at(0, 5), at(1, 4), at(3, 2), at(5, 5), at(7, 3), at(0, 10)]).toEqual([0, 1, 3, 0, 2, 0]);
   });
   it('3 of 5, in both languages', async () => {
      await shelf(zoo({ current: 3, to_go: 2, gifts: 0, newest: null }));
      expect(q('[data-zooline]')?.textContent).toBe('3 of 5 on-time payments in a row. At 5, your Moodeng feeds the real Moo Deng.');
      expect(q('[data-zookeep]')).toBeNull();
   });
   it('in Filipino', async () => {
      await shelf(zoo({ current: 3, to_go: 2, gifts: 0, newest: null }), 'fil');
      expect(q('[data-zooline]')?.textContent).toBe(
         '3 sa 5 bayad on time na sunod-sunod. Sa 5, pakakainin ng Moodeng mo ang totoong Moo Deng.'
      );
   });
   it('switched off: the shelf as it was', async () => {
      await shelf(null);
      expect(q('[data-trophies]')).not.toBeNull();
      expect(q('[data-zooline],[data-zookeep]')).toBeNull();
   });
   it('the keepsake has her count and opens the card again; once it is sent, in the past', async () => {
      await shelf(zoo({ current: 7, to_go: 3, gifts: 2, newest: gift({ step: 2, seen: true, status: 'sent' }) }));
      expect(q('[data-zookeep] b')?.textContent).toBe('2');
      expect(card()).toBeNull();
      await click('[data-zookeep] button');
      expect(q('#zoo-p')?.textContent).toBe(
         "You paid on time 5 times in a row. We gave $5 in Bituin's name to the zoo in Thailand where the real Moo Deng lives. It pays for the animals' food."
      );
      await click('[data-testid=zoo-thanks]');
      expect(card()).toBeNull();
   });
});

describe('the card', () => {
   const Page = ({ lang = 'en', blocked = false }: { lang?: 'en' | 'fil'; blocked?: boolean }) =>
      h(ZooArrival, { state: useZooGift(true), lang, from: 'place', blocked });
   const world = (z: Record<string, unknown> | null) => Object.assign(makeWorld('base'), { zoo: z });
   it('comes once by itself; "Thank you" marks it as seen', async () => {
      const w = world(answer());
      await show(h(Page), createMockPandesalApi(w));
      expect(q('#zoo-t')?.textContent).toBe('Your Moodeng fed the real Moo Deng!');
      expect(q('#zoo-p')?.textContent).toBe(
         "You paid on time 5 times in a row. So we are giving $5 in Bituin's name to the zoo in Thailand where the real Moo Deng lives. It pays for the animals' food."
      );
      await click('[data-testid=zoo-thanks]');
      expect(card()).toBeNull();
      expect((w.zoo?.newest as { seen: boolean }).seen).toBe(true);
   });
   it('in Filipino, without a name', async () => {
      box.locale = 'fil';
      await show(h(Page, { lang: 'fil' }), createMockPandesalApi(world(answer({ newest: gift({ name: null }) }))));
      expect(q('#zoo-p')?.textContent).toBe(
         'Nakabayad ka on time nang 5 beses na sunod-sunod. Kaya magbibigay kami ng $5 sa ngalan ng Moodeng mo sa zoo sa Thailand kung saan nakatira ang totoong Moo Deng. Para ito sa pagkain ng mga hayop.'
      );
   });
   it('waits while something else is in front; seen or switched off: nothing', async () => {
      await show(h(Page, { blocked: true }), createMockPandesalApi(world(answer())));
      expect(card()).toBeNull();
      await show(h(Page), createMockPandesalApi(world(answer({ newest: gift({ seen: true }) }))));
      expect(card()).toBeNull();
      await show(h(Page), createMockPandesalApi(world(null)));
      expect(card()).toBeNull();
   });
   it('Share hands over the words and her link, and does not close the card', async () => {
      const share = vi.fn(async (..._: ShareData[]) => undefined);
      Object.defineProperty(navigator, 'share', { value: share, configurable: true });
      await show(h(Page), createMockPandesalApi(world(answer())));
      await click('[data-testid=zoo-share]');
      expect(share.mock.calls[0][0].text).toBe(
         'My Moodeng fed the real Moo Deng. I build my credit with Moodeng Credit. https://moodeng.app'
      );
      expect(card()).not.toBeNull();
      Reflect.deleteProperty(navigator, 'share');
   });
});

describe("the team's list", () => {
   const row = (id: string, change: Record<string, unknown> = {}): Record<string, unknown> => ({
      id,
      user_id: `00000000-0000-0000-0000-00000000000${id}`,
      step: 1,
      usd: 5,
      moodeng_name: 'Bituin',
      earned_at: '2027-01-02T17:30:00Z',
      status: 'owed',
      sent_at: null,
      ...change
   });
   it('empty', async () => {
      box.rpc.mockResolvedValue({ data: [], error: null });
      await show(h(ZooGiftsSection));
      expect(document.body.textContent).toContain('No zoo gifts owed.');
   });
   it('a gift owed (its day in Manila), marked as sent only after the question', async () => {
      let list = [row('1'), row('2', { status: 'sent', sent_at: '2027-01-03T02:00:00Z', moodeng_name: null })];
      box.rpc.mockImplementation(async (fn: string) => {
         if (fn === 'admin_zoo_gift_sent') {
            list = list.map((g) => ({ ...g, status: 'sent', sent_at: '2027-01-04T02:00:00Z' }));
            return { data: { ok: true, already: false }, error: null };
         }
         return { data: list, error: null };
      });
      await show(h(ZooGiftsSection));
      expect(document.body.textContent).toContain('Zoo gifts owed (1)');
      expect(document.body.textContent).toContain('earned Jan 3, 2027');
      expect(q('a[href="/admin/user/00000000-0000-0000-0000-000000000001"]')).not.toBeNull();
      expect(q('details')?.hasAttribute('open')).toBe(false);
      const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
      await click('article button');
      expect(box.rpc).toHaveBeenCalledTimes(1);
      ask.mockReturnValue(true);
      await click('article button');
      expect(box.rpc).toHaveBeenCalledWith('admin_zoo_gift_sent', { p_id: '1' });
      expect(document.body.textContent).toContain('No zoo gifts owed.');
      expect(document.body.textContent).toContain('Sent (2)');
   });
   it('a refused read is said', async () => {
      box.rpc.mockResolvedValue({ data: null, error: { message: 'Admins only' } });
      await show(h(ZooGiftsSection));
      expect(q('[role=alert]')?.textContent).toBe('Admins only');
   });
});
