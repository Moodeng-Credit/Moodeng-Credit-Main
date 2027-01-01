// The dressing room (/dress, switch `dress`): what is drawn in which order, one piece per place, a try-on that is never saved,
// buying, prize boxes, gold read from the on-time streak, her name, and nothing at all with the switch off. Mock server.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPandesalApi, readDress, readDressBox, readDressBuy, readDressLook, readDressWear } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { COLOURS } from '@/views/pandesal/dress/colours';
import DressPage from '@/views/pandesal/dress/DressPage';
import { DRESS_IDS } from '@/views/pandesal/dress/ids';
import { LAYERS } from '@/views/pandesal/dress/layers';
import { changed, cleanName, howLine, lookOf, nameOk, pieceName, shelfOf, stack, surprise, wearSaver } from '@/views/pandesal/dress/model';
import { DRESS_STRINGS } from '@/views/pandesal/dress/strings';
import { useDressedDoll } from '@/views/pandesal/entry';
import { createMockPandesalApi, DRESS_CATALOGUE, makeWorld, type MockWorld, POSE_CATALOGUE } from '@/views/pandesal/mockApi';
import { DRESS_SLOTS, type DressState, type DressWorn, type PandesalApi } from '@/views/pandesal/types';

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));

const files = (w: DressWorn) => stack(w).map((d) => d.layer[0]);
const worldOf = (change: (w: MockWorld) => void = () => undefined, ...presets: string[]) => {
   const w = makeWorld(...(presets.length ? presets : ['dressing']));
   change(w);
   return w;
};
const stateOf = async (w: MockWorld) => (await createMockPandesalApi(w).dress?.()) as DressState;

describe('the catalogue', () => {
   const sql = readFileSync('supabase/migrations/20270102160000_dressing_room.sql', 'utf8');
   it('the migration, the pretend server and the pictures name the same 50 pieces', () => {
      const rows = [...sql.matchAll(/\('((?:head|top|bottom|feet|neck|hands|held)-\w+)', '(\w\w)', '(\w+)', (\w+), (\w+), \d+\)/g)].map(
         (m) => ({
            id: m[1],
            slot: m[1].split('-')[0],
            country: m[2],
            how: m[3],
            price: m[4] === 'null' ? null : Number(m[4]),
            gold: m[5] === 'null' ? null : Number(m[5])
         })
      );
      expect(rows).toHaveLength(50);
      expect(rows).toEqual(DRESS_CATALOGUE);
      expect([...DRESS_IDS].sort()).toEqual(rows.map((r) => r.id).sort());
      expect(Object.keys(LAYERS).sort()).toEqual([...DRESS_IDS].sort());
   });
   it('is off in the migration', () => expect(sql).toContain("('dress', 'off')"));
   it('every layer has its picture, and every picture is used; a fully dressed doll stays under 200 KB', () => {
      const dir = 'public/pandesal/dress/';
      const used = new Set([
         'thumbs',
         'box-lid',
         'box-base',
         'doll',
         'head',
         'toes',
         ...Object.values(LAYERS).flatMap((l) => l.map((x) => x[0]))
      ]);
      // the colours and the photo booth have their own test (photoBooth.test.ts)
      const later = (f: string) =>
         /^(bg-|pose-|thumbs-poses)/.test(f) || Object.keys(COLOURS).some((id) => f.startsWith(`${id}.`) && f !== `${id}.webp`);
      for (const f of used) expect(existsSync(`${dir}${f}.webp`), f).toBe(true);
      expect(
         readdirSync(dir)
            .filter((f) => !later(f))
            .sort()
      ).toEqual([...used].map((f) => `${f}.webp`).sort());
      const size = (f: string) => statSync(`${dir}${f}.webp`).size;
      const heaviest: DressWorn = {};
      for (const slot of DRESS_SLOTS)
         heaviest[slot] = Object.keys(LAYERS)
            .filter((id) => id.startsWith(`${slot}-`))
            .sort((a, b) => LAYERS[b].reduce((n, l) => n + size(l[0]), 0) - LAYERS[a].reduce((n, l) => n + size(l[0]), 0))[0];
      expect(files(heaviest).reduce((n, f) => n + size(f), 0)).toBeLessThan(200 * 1024);
      expect(size('thumbs')).toBeLessThan(150 * 1024);
      for (const f of used) if (f !== 'thumbs') expect(size(f), f).toBeLessThan(35 * 1024);
   });
   it('every piece has its name in both languages', () => {
      for (const id of DRESS_IDS) for (const lang of ['en', 'fil'] as const) expect(pieceName(lang, id).length, id).toBeGreaterThan(2);
   });
});

describe('the strings', () => {
   it('both languages, the same blanks, no amount written in, no word we avoid', () => {
      const holes = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
      for (const [k, v] of Object.entries(DRESS_STRINGS)) {
         expect(v.en.trim() && v.fil.trim(), k).toBeTruthy();
         expect(holes(v.fil), k).toEqual(holes(v.en));
         for (const s of [v.en, v.fil]) {
            expect(s, k).not.toMatch(/\d+\s*Pandesal/i);
            expect(s, k).not.toMatch(/\b(wallet|loan shark|bets?|betting|gambl\w*|jackpot|cashback|win money|tiers?|levels?|limited)\b/i);
         }
      }
   });
});

describe('how she is drawn', () => {
   it('bare: her body, then her head', () => expect(files({})).toEqual(['doll', 'head']));
   it('shoes under the skirt, the blouse over it, the garland under her chin, the hat on top, her toes round what she holds', () =>
      expect(
         files({
            held: 'held-ph_bayong',
            head: 'head-ph_salakot',
            neck: 'neck-th_malai',
            top: 'top-ph_baro',
            bottom: 'bottom-ph_saya',
            feet: 'feet-ph_bakya'
         })
      ).toEqual([
         'doll',
         'feet-ph_bakya',
         'bottom-ph_saya',
         'top-ph_baro',
         'neck-th_malai',
         'head',
         'head-ph_salakot',
         'held-ph_bayong',
         'toes'
      ]));
   it('the umbrella opens behind her, and its bamboo is in front', () =>
      expect(files({ held: 'held-th_umbrella' })).toEqual(['held-th_umbrella-behind', 'doll', 'head', 'held-th_umbrella', 'toes']));
   it('cuffs on her legs go under a skirt, those on her wrists over a sleeve; the nails over a sleeve too, but never over what she holds', () => {
      expect(files({ hands: 'hands-kh_armlets', bottom: 'bottom-ph_saya', top: 'top-ph_camisa' })).toEqual([
         'doll',
         'hands-kh_armlets-low',
         'bottom-ph_saya',
         'top-ph_camisa',
         'hands-kh_armlets',
         'head'
      ]);
      expect(files({ hands: 'hands-th_nails', top: 'top-ph_camisa' })).toEqual(['doll', 'top-ph_camisa', 'head', 'hands-th_nails']);
      expect(files({ hands: 'hands-th_nails', held: 'held-ph_parol' })).toEqual([
         'doll',
         'head',
         'hands-th_nails',
         'held-ph_parol',
         'toes'
      ]);
   });
   it('a try-on takes its own place only, and is not what she wears', () => {
      const worn: DressWorn = { top: 'top-ph_camisa', bottom: 'bottom-ph_saya' };
      expect(lookOf(worn, 'top-ph_baro')).toEqual({ top: 'top-ph_baro', bottom: 'bottom-ph_saya' });
      expect(worn.top).toBe('top-ph_camisa');
   });
});

describe('the rules', () => {
   it('a new user: the four free pieces', async () => {
      const s = await stateOf(worldOf());
      expect(s.pieces.filter((p) => p.owned && p.slot !== 'pose').map((p) => p.id)).toEqual([
         'head-ph_flowers',
         'top-ph_camisa',
         'bottom-ph_saya',
         'feet-ph_tsinelas'
      ]);
   });
   it('gold follows the on-time streak', async () => {
      const gold = async (best: number) =>
         (await stateOf(worldOf((w) => (w.dress.best = best)))).pieces
            .filter((p) => p.how === 'gold' && p.owned && p.slot !== 'pose')
            .map((p) => p.id);
      expect(await gold(0)).toEqual([]);
      expect(await gold(1)).toEqual(['neck-ph_tamborin']);
      expect(await gold(4)).toEqual(['neck-ph_tamborin', 'hands-gold_bangles']);
      expect(await gold(10)).toHaveLength(4);
   });
   it('how a piece is got, in words', async () => {
      const s = await stateOf(worldOf((w) => (w.dress.best = 1)));
      const line = (id: string) => howLine(s.pieces.find((p) => p.id === id)!, 'en');
      expect(line('neck-ph_tamborin')).toBe('Earned by paying on time');
      expect(line('hands-th_belt')).toBe('Pay on time 5 times in a row to earn this');
      expect(line('held-ph_parol')).toBe('Comes in a prize box');
      expect(line('top-ph_baro')).toBeNull();
      expect(howLine({ ...s.pieces.find((p) => p.id === 'neck-ph_tamborin')!, owned: false }, 'fil')).toBe(
         'Magbayad nang on time nang isang beses para makuha ito'
      );
   });
   it('a place has only the headings of countries that have something for it', async () => {
      const s = await stateOf(worldOf());
      expect(shelfOf(s.pieces, 'feet').map((g) => g.country)).toEqual(['ph']);
      expect(shelfOf(s.pieces, 'top').map((g) => g.country)).toEqual(['ph', 'th', 'kh', 'id']);
   });
   it('"Surprise me": only hers, one for each place she has something for, and not the same outfit again', async () => {
      const s = await stateOf(worldOf(undefined, 'dressing_rich'));
      const own = new Set(s.pieces.filter((p) => p.owned).map((p) => p.id));
      for (let i = 0; i < 40; i++) {
         const next = surprise(s.pieces, s.worn);
         for (const slot of DRESS_SLOTS)
            if (next[slot]) expect(own.has(next[slot] as string) && next[slot]?.startsWith(`${slot}-`)).toBe(true);
         expect(changed(s.worn, next).length).toBeGreaterThan(0);
      }
   });
   it('her name', () => {
      for (const ok of ['', 'Mutya', 'Niña', "D'Bee", 'Moo-Moo', 'Mutya ng Gabii']) expect(nameOk(ok), ok).toBe(true);
      for (const bad of ['M', 'Moo2', 'moo.app', 'a/b', '<b>', 'Abcdefghijklmno', '--', ' x', 'Moo😀'])
         expect(nameOk(bad), bad).toBe(false);
      expect(cleanName('  Mutya   Ng ')).toBe('Mutya Ng');
      expect(cleanName('D\u2019Bee')).toBe("D'Bee");
   });
});

describe('boxes', () => {
   const boxes = async (stars: number, days: number, weeks = 0) =>
      (await stateOf(worldOf((w) => (Object.assign(w.played, { stars }), Object.assign(w.dress, { days, weeks }))))).boxes;
   it('one for every ten stars, one for a week with five days', async () => {
      expect(await boxes(9, 4)).toEqual({ waiting: 0, stars: { n: 9, of: 10 }, week: { n: 4, of: 5 } });
      expect(await boxes(27, 7, 2)).toEqual({ waiting: 5, stars: { n: 7, of: 10 }, week: { n: 5, of: 5 } });
   });
   it('none opens twice; each gives a piece she did not have, never a gold one', async () => {
      const w = worldOf((x) => (x.played.stars = 20));
      const api = createMockPandesalApi(w);
      const a = await api.dressBox?.();
      const b = await api.dressBox?.();
      expect(a?.ok && b?.ok && a.piece !== b.piece && b.waiting === 0).toBe(true);
      expect(await api.dressBox?.()).toEqual({ ok: false, reason: 'none' });
      expect(w.dress.owned.every((id) => ['buy', 'box'].includes(DRESS_CATALOGUE.find((p) => p.id === id)?.how ?? ''))).toBe(true);
   });
   it('everything is hers: Pandesal instead', async () => {
      const w = worldOf((x) => {
         x.played.stars = 10;
         x.dress.owned = [...DRESS_CATALOGUE, ...POSE_CATALOGUE].filter((p) => p.how === 'buy' || p.how === 'box').map((p) => p.id);
      });
      expect(await createMockPandesalApi(w).dressBox?.()).toEqual({ ok: true, piece: null, points: 5, spend: 47, waiting: 0 });
   });
});

describe('saving what she wears', () => {
   const gate = () => {
      const calls: unknown[] = [];
      const open: ((ok: boolean) => void)[] = [];
      const answer = (worn: unknown) =>
         new Promise<{ ok: true; worn: DressWorn } | { ok: false; reason: 'error' }>((r) =>
            open.push((ok) => r(ok ? { ok: true, worn: worn as DressWorn } : { ok: false, reason: 'error' }))
         );
      const api: Pick<PandesalApi, 'dressWear' | 'dressWearAll'> = {
         dressWear: (slot, piece) => (calls.push([slot, piece]), answer({})),
         dressWearAll: (o) => (calls.push(o), answer(o))
      };
      return { calls, open, api };
   };
   it('one call at a time; taps meanwhile go together in the next', async () => {
      const g = gate();
      const fail = vi.fn();
      const s = wearSaver(g.api, {}, { saved: () => undefined, fail });
      const done = s.want({ top: 'top-ph_camisa' });
      void s.want({ top: 'top-ph_kimona' });
      void s.want({ top: 'top-ph_kimona', bottom: 'bottom-ph_saya' });
      expect(g.calls).toEqual([['top', 'top-ph_camisa']]);
      g.open[0](true);
      await vi.waitFor(() => expect(g.calls).toHaveLength(2));
      expect(g.calls[1]).toEqual({ top: 'top-ph_kimona', bottom: 'bottom-ph_saya' });
      g.open[1](true);
      await done;
      expect(g.calls).toHaveLength(2);
      expect(fail).not.toHaveBeenCalled();
   });
   it('a failed save puts back what was saved last', async () => {
      const g = gate();
      const fail = vi.fn();
      const s = wearSaver(g.api, { top: 'top-ph_camisa' }, { saved: () => undefined, fail });
      const done = s.want({});
      expect(g.calls).toEqual([['top', null]]);
      g.open[0](false);
      await done;
      expect(fail).toHaveBeenCalledWith({ top: 'top-ph_camisa' });
      expect(s.wanted()).toEqual({ top: 'top-ph_camisa' });
   });
});

describe('reading the server', () => {
   it('off, broken or odd answers', () => {
      for (const raw of [null, { ok: false, reason: 'off' }, { ok: true }, { ok: true, to_spend: 3, pieces: [{ id: 'top-tuxedo' }] }])
         expect(readDress(raw)).toBeNull();
      expect(readDressLook({ ok: false })).toBeNull();
      expect(readDressLook({ ok: true, worn: { top: 'top-ph_baro', head: 'top-ph_baro', feet: 'feet-moonboots' } })).toEqual({
         top: 'top-ph_baro'
      });
      expect(readDressWear({ ok: false, reason: 'whatever' })).toEqual({ ok: false, reason: 'error' });
      expect(readDressBuy({ ok: false, reason: 'short', need: 4 }, 'top-ph_baro')).toEqual({ ok: false, reason: 'short', need: 4 });
      expect(readDressBox({ ok: true, piece: 'top-tuxedo', points: 0, to_spend: 2 })).toEqual({ ok: false, reason: 'error' });
   });
   it('calls the functions of the migration with their own names', async () => {
      const seen: [string, unknown][] = [];
      const api = createPandesalApi((fn, args) => (seen.push([fn, args]), Promise.resolve({ data: null, error: null })));
      await api.dress?.();
      await api.dressLook?.();
      await api.dressWear?.('top', null);
      await api.dressWearAll?.({});
      await api.dressBuy?.('top-ph_baro', 'k');
      await api.dressName?.('Mutya');
      await api.dressBox?.();
      const sql = readFileSync('supabase/migrations/20270102160000_dressing_room.sql', 'utf8');
      expect(seen).toHaveLength(7);
      for (const [fn, args] of seen) {
         const sig = sql.match(new RegExp(`create or replace function public\\.${fn}\\(([^)]*)\\)`))?.[1];
         expect(sig, fn).toBeDefined();
         for (const a of Object.keys((args as object) ?? {})) expect(sig, `${fn} ${a}`).toContain(a);
      }
   });
});

// ── the page ──
let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;
beforeEach(() => {
   (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
   box.locale = 'en';
   host = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
   act(() => root?.unmount());
   root = null;
   host.remove();
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 15))));
const draw = async (w: MockWorld, what: () => unknown = DressPage) => {
   const log: string[] = [];
   const api = createMockPandesalApi(w, { log });
   root = createRoot(host);
   act(() =>
      root?.render(
         h(
            QueryClientProvider,
            { client: new QueryClient() },
            h(PandesalApiProvider, { api }, h(MemoryRouter, null, h(what as () => null)))
         )
      )
   );
   await settle();
   await settle();
   return log;
};
const $ = (s: string) => host.querySelector<HTMLElement>(s);
const tap = async (s: string) => {
   act(() => $(s)?.click());
   await settle();
};
const on = () => ($('[data-doll]')?.dataset.doll ?? '').split(' ').filter(Boolean).sort();

describe('the page', () => {
   it('the switch off: closed, and no piece of it', async () => {
      await draw(makeWorld('base'));
      expect($('[data-testid=dress-closed]')?.textContent).toBe('Nothing here for now.');
      expect($('[data-doll]')).toBeNull();
   });
   it('a tap puts a piece on and saves it; the bottom stays when the top changes; a second tap takes it off', async () => {
      const w = worldOf((x) => (x.dress.owned = ['top-ph_kimona']));
      await draw(w);
      await tap('[data-tab=bottom]');
      await tap('[data-piece=bottom-ph_saya]');
      await tap('[data-tab=top]');
      await tap('[data-piece=top-ph_camisa]');
      await tap('[data-piece=top-ph_kimona]');
      expect(on()).toEqual(['bottom-ph_saya', 'top-ph_kimona']);
      expect(w.dress.worn).toEqual({ bottom: 'bottom-ph_saya', top: 'top-ph_kimona' });
      expect($('[data-piece=top-ph_kimona]')?.getAttribute('aria-pressed')).toBe('true');
      await tap('[data-piece=top-ph_kimona]');
      expect(w.dress.worn).toEqual({ bottom: 'bottom-ph_saya' });
   });
   it('a try-on shows on her, says so, is never saved, and ends with the next tap', async () => {
      const w = worldOf((x) => Object.assign(x, { spend: 5, dress: { ...x.dress, worn: { top: 'top-ph_camisa' } } }));
      const log = await draw(w);
      await tap('[data-piece=top-ph_baro]');
      expect(on()).toEqual(['top-ph_baro']);
      expect($('[data-testid=dress-try]')?.textContent).toContain('Trying it on');
      expect($('[data-testid=dress-try]')?.textContent).toContain('25 more to go');
      expect($('[data-testid=dress-get]')).toBeNull();
      expect(w.dress.worn).toEqual({ top: 'top-ph_camisa' });
      await tap('.drs-x');
      expect(on()).toEqual(['top-ph_camisa']);
      expect(log.filter((f) => f.startsWith('dress_'))).toEqual([]);
   });
   it('buying: the question first, then it is hers and stays on', async () => {
      const w = worldOf((x) => (x.spend = 20));
      await draw(w);
      await tap('[data-piece=top-ph_kimona]');
      await tap('[data-testid=dress-get]');
      expect($('[data-testid=dress-try]')?.textContent).toContain('Get the kimona for 12 Pandesal?');
      expect(w.spend).toBe(20);
      await tap('[data-testid=dress-yes]');
      await settle();
      expect(w.spend).toBe(8);
      expect(w.dress).toMatchObject({ owned: ['top-ph_kimona'], worn: { top: 'top-ph_kimona' } });
      expect($('[data-testid=dress-try]')).toBeNull();
   });
   it('a failed save: back to before, with one plain line', async () => {
      const w = worldOf((x) => (x.dress.failWear = true));
      await draw(w);
      await tap('[data-piece=top-ph_camisa]');
      expect(on()).toEqual([]);
      expect(host.textContent).toContain('That did not save. Try again.');
   });
   it('a screen reader hears what a piece is, whether she wears it, and how it is got', async () => {
      await draw(worldOf((x) => (x.dress.worn = { top: 'top-ph_camisa' })));
      const say = (id: string) => $(`[data-piece=${id}]`)?.getAttribute('aria-label');
      expect(say('top-ph_camisa')).toBe('Camisa de chino. Wearing. Take off');
      expect(say('top-ph_baro')).toBe('Baro with butterfly sleeves. 30 Pandesal');
      expect(say('top-kh_blouse')).toBe('Lace blouse. Comes in a prize box');
      await tap('[data-tab=head]');
      expect(say('head-th_chada')).toBe('Golden chada. Pay on time 10 times in a row to earn this');
      expect($('[data-doll]')?.getAttribute('aria-label')).toBe('Your Moodeng, camisa de chino');
   });
   it('a box: open it, see what came, put it on', async () => {
      const w = worldOf((x) => (Object.assign(x.played, { stars: 10 }), (x.dress.next = 'held-ph_parol')));
      await draw(w);
      expect($('[data-testid=dress-box]')?.textContent).toContain('A prize box is waiting');
      await tap('[data-testid=dress-box-open]');
      expect($('[data-testid=dress-won]')?.textContent).toContain('You won the parol!');
      expect($('[data-testid=dress-box]')).toBeNull();
      await tap('[data-testid=dress-won-wear]');
      expect(w.dress.worn).toEqual({ held: 'held-ph_parol' });
   });
   it('"Surprise me" only with three pieces or more', async () => {
      await draw(worldOf());
      expect($('[data-testid=dress-surprise]')).not.toBeNull();
   });
   it('Filipino', async () => {
      box.locale = 'fil';
      await draw(worldOf());
      expect(host.textContent).toContain('Bihisan si Moodeng');
      expect(host.textContent).toContain('May prize box sa bawat 10 bituin sa Morning Rush: 0\u00A0sa\u00A010');
   });
});

describe('the dashboard', () => {
   let seen: ReturnType<typeof useDressedDoll> = null;
   const Probe = () => {
      seen = useDressedDoll();
      return null;
   };
   it('dressed = her clothes; bare, or the switch off = exactly as before (and nothing is asked with spending off)', async () => {
      await draw(
         worldOf((x) => (x.dress.worn = { top: 'top-ph_camisa' })),
         Probe
      );
      expect(seen).toEqual({ worn: { top: 'top-ph_camisa' }, alt: 'Your Moodeng' });
      act(() => root?.unmount());
      await draw(worldOf(), Probe);
      expect(seen).toBeNull();
      act(() => root?.unmount());
      await draw(makeWorld('base'), Probe);
      expect(seen).toBeNull();
      act(() => root?.unmount());
      const log = await draw(makeWorld('off'), Probe);
      expect(seen).toBeNull();
      expect(log).not.toContain('my_dress_look');
   });
});
