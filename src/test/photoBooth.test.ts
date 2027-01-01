// The photo booth (/dress?photo=1) and the colours: what the migration, the pretend server and the pictures agree on, what a
// close-up is drawn from, that a try-on is never shared, and that only a real share is paid. Mock server, no real drawing.
import { act, createElement as h } from 'react';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPandesalApi, readDress, readDressLook, readDressShare } from '@/views/pandesal/api';
import { PandesalApiProvider } from '@/views/pandesal/apiContext';
import { COLOURS, OWN_DOT, POSE_IDS } from '@/views/pandesal/dress/colours';
import DressPage from '@/views/pandesal/dress/DressPage';
import { LAYERS } from '@/views/pandesal/dress/layers';
import { changed, howLine, inColour, layersOf, ownedCount, pieceName, stack, surprise, thumbOf } from '@/views/pandesal/dress/model';
import { POSES } from '@/views/pandesal/dress/poses';
import { closeUp, layersFor, placeIn, POSTER } from '@/views/pandesal/dress/poster';
import { sharePoster } from '@/views/pandesal/dress/sharePoster';
import { useDressedDoll } from '@/views/pandesal/entry';
import { createMockPandesalApi, makeWorld, type MockWorld, POSE_CATALOGUE } from '@/views/pandesal/mockApi';
import type { DressState, DressWorn } from '@/views/pandesal/types';

const box = vi.hoisted(() => ({ locale: 'en' as 'en' | 'fil' }));
vi.mock('@/i18n', async (orig) => ({ ...(await orig<object>()), useLocalization: () => ({ locale: box.locale }) }));
// (there is no canvas here: what would be drawn is kept, and a small file stands for it)
const drawn = vi.hoisted(() => ({
   specs: [] as { pose: string; title: string; line: string; link: string; full: boolean; backdrop: number }[]
}));
vi.mock('@/views/pandesal/dress/poster', async (orig) => ({
   ...(await orig<object>()),
   drawPoster: (_: unknown, s: (typeof drawn.specs)[number]) => (drawn.specs.push(s), Promise.resolve(true)),
   toPng: () => Promise.resolve(new Blob(['x'], { type: 'image/png' }))
}));

const DIR = 'public/pandesal/dress/';
const size = (f: string) => statSync(`${DIR}${f}.webp`).size;
const sql = readFileSync('supabase/migrations/' + readdirSync('supabase/migrations').find((f) => f.endsWith('_photo_booth.sql')), 'utf8');
const worldOf = (change: (w: MockWorld) => void = () => undefined, preset = 'dressing') => {
   const w = makeWorld(preset);
   change(w);
   return w;
};
const stateOf = async (w: MockWorld) => (await createMockPandesalApi(w).dress?.()) as DressState;
const files = (w: DressWorn) => stack(w).map((d) => d.layer[0]);

describe('the catalogue', () => {
   it('the migration, the pretend server and the pictures name the same poses', () => {
      const rows = [...sql.matchAll(/\('(pose-\w+)', '(\w+)', '(\w+)', (\w+), (\w+), \d+\)/g)].map((m) => ({
         id: m[1],
         slot: 'pose',
         country: m[2],
         how: m[3],
         price: m[4] === 'null' ? null : Number(m[4]),
         gold: m[5] === 'null' ? null : Number(m[5])
      }));
      expect(rows).toHaveLength(10);
      expect(rows).toEqual(POSE_CATALOGUE);
      expect(rows.map((r) => r.id)).toEqual([...POSE_IDS]);
      expect(Object.keys(POSES)).toEqual([...POSE_IDS]);
   });
   it('the migration, the pictures and the dots name the same colours, for every top and bottom', () => {
      const rows = Object.fromEntries(
         [...sql.matchAll(/\('((?:head|top|bottom)-\w+)', '([a-z ]+)'\)/g)].map((m) => [m[1], m[2].split(' ')])
      );
      expect(rows).toEqual(COLOURS);
      expect(Object.keys(OWN_DOT)).toEqual(Object.keys(COLOURS));
      for (const id of Object.keys(LAYERS)) if (/^(top|bottom)-/.test(id)) expect(COLOURS[id]?.length, id).toBeGreaterThan(0);
   });
   it('every picture is there and small', () => {
      for (const [id, cs] of Object.entries(COLOURS))
         for (const c of cs) {
            expect(size(`${id}.${c}`), `${id}.${c}`).toBeLessThan(40 * 1024);
            expect(size(`${id}.${c}.thumb`)).toBeLessThan(8 * 1024);
         }
      for (const l of Object.values(POSES).flat()) expect(size(l[0]), l[0]).toBeLessThan(45 * 1024);
      for (const b of [1, 2, 3]) expect(size(`bg-${b}`)).toBeLessThan(120 * 1024);
      expect(size('thumbs-poses')).toBeLessThan(40 * 1024);
      const known = [
         ...Object.entries(COLOURS).flatMap(([id, cs]) => cs.map((c) => `${id}.${c}`)),
         ...Object.values(POSES).flatMap((l) => l.map((x) => x[0]))
      ];
      const there = readdirSync(DIR).filter((f) => !f.endsWith('.thumb.webp') && (/^pose-/.test(f) || f.split('.').length === 3));
      expect(there.sort()).toEqual(known.map((f) => `${f}.webp`).sort());
   });
   it('poses have their names', () => {
      expect(POSE_IDS.map((id) => pieceName('en', id))).toEqual([
         'smile',
         'finger heart',
         'peace sign',
         'shy',
         'big heart',
         'flying kiss',
         'cat paws',
         'pogi sign',
         'wai',
         'hooray'
      ]);
      expect(pieceName('fil', 'pose-cheek_heart')).toBe('malaking puso');
   });
});

describe('colours', () => {
   it('the same place, another picture; a colour the piece does not have is its own', () => {
      expect(files({ top: 'top-ph_kimona.blue' })).toEqual(['doll', 'top-ph_kimona.blue', 'head']);
      expect(layersOf('top-ph_kimona.blue')[0].slice(1)).toEqual(LAYERS['top-ph_kimona'][0].slice(1));
      expect(layersOf('top-ph_kimona.red')).toEqual(LAYERS['top-ph_kimona']);
      expect(inColour('top-ph_kimona.blue', null)).toBe('top-ph_kimona');
      expect(pieceName('en', 'top-ph_kimona.blue')).toBe('kimona');
      expect(thumbOf('top-ph_kimona.blue').backgroundImage).toContain('top-ph_kimona.blue.thumb.webp');
      expect(existsSync(`${DIR}top-ph_kimona.blue.thumb.webp`)).toBe(true);
   });
   it('read from the server beside the pieces; unknown colours and old servers = its own', () => {
      const worn = { top: 'top-ph_kimona', feet: 'feet-ph_bakya', pose: 'pose-kiss' };
      expect(readDressLook({ ok: true, worn, colors: { top: 'blue', feet: 'blue' } })).toEqual({
         top: 'top-ph_kimona.blue',
         feet: 'feet-ph_bakya'
      });
      expect(readDressLook({ ok: true, worn })).toEqual({ top: 'top-ph_kimona', feet: 'feet-ph_bakya' });
      expect(readDressLook({ ok: true, worn: { top: 'top-ph_kimona' }, colors: { top: 'red' } })).toEqual({ top: 'top-ph_kimona' });
      const old = readDress({
         ok: true,
         to_spend: 1,
         pieces: [{ id: 'top-ph_camisa', slot: 'top', country: 'ph', how: 'free', owned: true }]
      });
      expect(old?.pieces[0].colors).toEqual([]);
      expect(old?.share).toBeNull();
   });
   it('sent apart from the piece, and only when there is one', async () => {
      const seen: [string, unknown][] = [];
      const api = createPandesalApi((fn, args) => (seen.push([fn, args]), Promise.resolve({ data: null, error: null })));
      await api.dressWear?.('top', 'top-ph_kimona.blue');
      await api.dressWear?.('top', 'top-ph_kimona');
      await api.dressWearAll?.({ top: 'top-ph_kimona.blue', pose: 'pose-shy' });
      await api.dressWearAll?.({ top: 'top-ph_kimona' });
      await api.dressShare?.();
      expect(seen).toEqual([
         ['dress_wear', { p_slot: 'top', p_piece: 'top-ph_kimona', p_color: 'blue' }],
         ['dress_wear', { p_slot: 'top', p_piece: 'top-ph_kimona' }],
         ['dress_wear_all', { p_outfit: { top: 'top-ph_kimona', pose: 'pose-shy' }, p_colors: { top: 'blue' } }],
         ['dress_wear_all', { p_outfit: { top: 'top-ph_kimona' } }],
         ['dress_share', undefined]
      ]);
      for (const [fn, args] of seen) {
         const sig = sql.match(new RegExp(`create or replace function public\\.${fn}\\(([^)]*)\\)`))?.[1];
         expect(sig, fn).toBeDefined();
         for (const a of Object.keys((args as object) ?? {})) expect(sig, `${fn} ${a}`).toContain(a);
      }
   });
   it('a change of colour is a change; "Surprise me" keeps her pose and deals with clothes only', async () => {
      expect(changed({ top: 'top-ph_kimona' }, { top: 'top-ph_kimona.blue' })).toEqual(['top']);
      expect(changed({}, { pose: 'pose-shy' })).toEqual(['pose']);
      const s = await stateOf(worldOf());
      expect(ownedCount(s.pieces)).toBe(4);
      expect(surprise(s.pieces, { pose: 'pose-shy' }).pose).toBe('pose-shy');
      expect(surprise(s.pieces, {}).pose).toBeUndefined();
   });
});

describe('the picture', () => {
   const worn: DressWorn = {
      head: 'head-id_udeng.rose',
      top: 'top-ph_baro',
      neck: 'neck-th_malai',
      hands: 'hands-pearls',
      held: 'held-ph_abaniko',
      bottom: 'bottom-ph_saya',
      feet: 'feet-ph_bakya'
   };
   it('a close-up: shoulders, blouse, pearls, garland, head, hat, earrings, and her paws on top; nothing of what she holds', () =>
      expect(closeUp(worn, 'pose-shy').map((l) => l[0])).toEqual([
         'pose-shy-back',
         'top-ph_baro',
         'hands-pearls',
         'neck-th_malai',
         'pose-shy-head',
         'head-id_udeng.rose',
         'hands-pearls-ear',
         'pose-shy-paws'
      ]));
   it('the smile has no paws; an unknown pose is the smile', () => {
      expect(closeUp({}, 'pose-smile').map((l) => l[0])).toEqual(['pose-smile-back', 'pose-smile-head']);
      expect(closeUp({}, 'pose-moonwalk')).toEqual(closeUp({}, 'pose-smile'));
   });
   it('standing: as in the dressing room', () =>
      expect(layersFor({ worn, pose: 'pose-shy', full: true }).map((l) => l[0])).toEqual(files(worn)));
   it('with every hat and pose, near or far, she stays on the paper and under her name', () => {
      for (const head of [undefined, ...Object.keys(LAYERS).filter((id) => id.startsWith('head-'))])
         for (const held of [undefined, 'held-th_umbrella'])
            for (const [pose, full] of [...POSE_IDS.map((p) => [p, false] as const), ['pose-smile', true] as const]) {
               const layers = layersFor({ worn: { head, held, top: 'top-ph_baro' }, pose, full });
               const { scale, x, y } = placeIn(layers, full);
               for (const l of layers) {
                  expect(y + l[3] * scale, `${head} ${pose}`).toBeGreaterThanOrEqual(345);
                  expect(x + l[2] * scale).toBeGreaterThan(0);
                  expect(x + (l[2] + l[4]) * scale).toBeLessThan(POSTER.w);
               }
            }
   });
});

describe('sharing', () => {
   const nav = (over: object) => {
      for (const k of ['share', 'canShare', 'clipboard'])
         Object.defineProperty(navigator, k, { value: undefined, configurable: true, writable: true });
      for (const [k, v] of Object.entries(over)) Object.defineProperty(navigator, k, { value: v, configurable: true, writable: true });
   };
   const picture = () => Promise.resolve(new Blob(['x'], { type: 'image/png' }));
   const ask = { caption: 'This is Mutya. https://moodeng.app', link: 'https://moodeng.app' };
   beforeEach(() => {
      URL.createObjectURL = () => 'blob:x';
      URL.revokeObjectURL = () => undefined;
      HTMLAnchorElement.prototype.click = vi.fn();
   });
   it('the share sheet gets the picture and the words', async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      nav({ share, canShare: () => true });
      expect(await sharePoster({ picture: picture(), ...ask })).toBe('shared');
      expect(share.mock.calls[0][0].files[0].name).toBe('moodeng.png');
      expect(share.mock.calls[0][0].text).toBe(ask.caption);
   });
   it('no files allowed, or no picture: the words alone', async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      nav({ share, canShare: () => false });
      await sharePoster({ picture: picture(), ...ask });
      await sharePoster({ picture: Promise.reject(new Error('no canvas')), ...ask });
      expect(share.mock.calls).toEqual([[{ text: ask.caption }], [{ text: ask.caption }]]);
   });
   it('closed is closed: nothing is saved or copied instead', async () => {
      const writeText = vi.fn();
      nav({ share: () => Promise.reject(new DOMException('', 'AbortError')), clipboard: { writeText } });
      expect(await sharePoster({ picture: picture(), ...ask })).toBe('cancelled');
      expect(writeText).not.toHaveBeenCalled();
   });
   it('no share sheet, or one that refuses: saved and copied; without a clipboard it did not work', async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      nav({ clipboard: { writeText } });
      expect(await sharePoster({ picture: picture(), ...ask })).toBe('saved');
      expect(writeText).toHaveBeenCalledWith('https://moodeng.app');
      nav({ share: () => Promise.reject(new DOMException('', 'NotAllowedError')), clipboard: { writeText } });
      expect(await sharePoster({ picture: picture(), ...ask })).toBe('saved');
      expect(await sharePoster({ picture: null, ...ask })).toBe('copied');
      nav({});
      expect(await sharePoster({ picture: picture(), ...ask })).toBe('failed');
   });
   it("the server's answer", () => {
      expect(readDressShare({ ok: true, paid: 5, to_spend: 12 })).toEqual({ ok: true, paid: 5, spend: 12 });
      expect(readDressShare({ ok: true, paid: 0 })).toEqual({ ok: true, paid: 0, spend: null });
      expect(readDressShare(null)).toEqual({ ok: false, reason: 'error' });
   });

   // ── the page ──
   let root: ReturnType<typeof createRoot> | null = null;
   let host: HTMLDivElement;
   beforeEach(() => {
      (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
      window.scrollTo = vi.fn() as never;
      box.locale = 'en';
      drawn.specs.length = 0;
      localStorage.clear();
      host = document.body.appendChild(document.createElement('div'));
      nav({});
   });
   afterEach(() => {
      act(() => root?.unmount());
      root = null;
      host.remove();
   });
   const settle = (ms = 15) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
   const draw = async (w: MockWorld, at = '/dress', what: () => unknown = DressPage) => {
      const log: string[] = [];
      const api = createMockPandesalApi(w, { log });
      root = createRoot(host);
      act(() =>
         root?.render(
            h(
               QueryClientProvider,
               { client: new QueryClient() },
               h(PandesalApiProvider, { api }, h(MemoryRouter, { initialEntries: [at] }, h(what as () => null)))
            )
         )
      );
      await settle();
      await settle(260);
      return log;
   };
   const $ = (s: string) => host.querySelector<HTMLButtonElement>(s);
   const tap = async (s: string, ms = 15) => {
      expect($(s), s).not.toBeNull();
      act(() => $(s)?.click());
      await settle(ms);
   };
   const says = () => $('[data-testid=booth-says]')?.textContent?.replace(/\u00A0/g, ' ');

   it('the dots: her own first, a tap changes and saves the colour; on a try-on it only tries; no dots for a hat of straw', async () => {
      const w = worldOf((x) => (x.dress.worn = { top: 'top-ph_camisa' }));
      await draw(w);
      expect([...host.querySelectorAll('[data-colour]')].map((e) => e.getAttribute('aria-label'))).toEqual([
         'Original',
         'Rose',
         'Blue',
         'Yellow'
      ]);
      await tap('[data-colour=blue]');
      expect(w.dress.worn).toEqual({ top: 'top-ph_camisa.blue' });
      expect($('[data-colour=blue]')?.getAttribute('aria-pressed')).toBe('true');
      expect($('[data-doll]')?.dataset.doll).toBe('top-ph_camisa.blue');
      expect($('[data-piece=top-ph_camisa]')?.getAttribute('aria-pressed')).toBe('true');
      await tap('[data-colour=own]');
      expect(w.dress.worn).toEqual({ top: 'top-ph_camisa' });
      await tap('[data-piece=top-ph_kimona]');
      await tap('[data-colour=purple]');
      expect($('[data-doll]')?.dataset.doll).toBe('top-ph_kimona.purple');
      expect(w.dress.worn).toEqual({ top: 'top-ph_camisa' });
      w.spend = 50;
      await tap('[data-tab=head]');
      expect($('.drs-dots')).toBeNull();
   });
   it('bought in the colour she tried', async () => {
      const w = worldOf((x) => (x.spend = 20));
      await draw(w);
      await tap('[data-piece=top-ph_kimona]');
      await tap('[data-colour=rose]');
      await tap('[data-testid=dress-get]');
      await tap('[data-testid=dress-yes]', 40);
      expect(w.dress).toMatchObject({ owned: ['top-ph_kimona'], worn: { top: 'top-ph_kimona.rose' } });
      expect(w.spend).toBe(8);
   });
   it('seven tabs and the camera; the booth opens, and its way back leads to the room', async () => {
      await draw(worldOf());
      expect(host.querySelectorAll('[role=tab]')).toHaveLength(7);
      await tap('[data-testid=dress-photo]', 260);
      expect($('[data-testid=booth-back]')?.textContent).toBe('\u2039 Dress Moodeng');
      expect(drawn.specs.at(-1)).toMatchObject({
         pose: 'pose-smile',
         title: 'My Moodeng',
         line: 'I build my credit with Moodeng Credit.',
         link: 'moodeng.app',
         full: false,
         backdrop: 1
      });
      await tap('[data-testid=booth-back]', 40);
      expect($('[role=tablist]')).not.toBeNull();
   });
   it('a pose of hers is taken and kept; one that is not can be tried, and then nothing can be shared or saved', async () => {
      const w = worldOf((x) => (x.spend = 7));
      await draw(w, '/dress?photo=1');
      await tap('[data-piece=pose-finger_heart]', 260);
      expect(w.dress.worn).toEqual({ pose: 'pose-finger_heart' });
      expect(drawn.specs.at(-1)?.pose).toBe('pose-finger_heart');
      await tap('[data-piece=pose-kiss]', 260);
      expect(drawn.specs.at(-1)?.pose).toBe('pose-kiss');
      expect($('[data-testid=booth-share]')?.disabled && $('[data-testid=booth-save]')?.disabled).toBe(true);
      expect($('[data-testid=dress-try]')?.textContent).toContain('1 more to go');
      expect(w.dress.worn).toEqual({ pose: 'pose-finger_heart' });
      await tap('[data-piece=pose-peace]');
      await tap('[data-testid=dress-get]');
      expect($('[data-testid=dress-try]')?.textContent).toContain('Get the peace sign for 6 Pandesal?');
      await tap('[data-testid=dress-yes]', 300);
      expect(w.dress).toMatchObject({ owned: ['pose-peace'], worn: { pose: 'pose-peace' } });
      expect($('[data-testid=booth-share]')?.disabled).toBe(false);
   });
   it('the gold pose says how it is earned', async () => {
      const s = await stateOf(worldOf());
      expect(howLine(s.pieces.find((p) => p.id === 'pose-cheer')!, 'en')).toBe('Pay on time 2 times in a row to earn this');
      expect((await stateOf(worldOf((w) => (w.dress.best = 2)))).pieces.find((p) => p.id === 'pose-cheer')?.owned).toBe(true);
   });
   it('a share is paid once a week, a closed share sheet is not', async () => {
      const w = worldOf((x) => Object.assign(x, { spend: 7, dress: { ...x.dress, name: 'Mutya' } }));
      const log = await draw(w, '/dress?photo=1');
      expect(says()).toBe('Share it and get 5 Pandesal, once a week.');
      nav({ share: () => Promise.reject(new DOMException('', 'AbortError')), canShare: () => true });
      await tap('[data-testid=booth-share]', 40);
      expect(log).not.toContain('dress_share');
      const share = vi.fn().mockResolvedValue(undefined);
      nav({ share, canShare: () => true });
      await tap('[data-testid=booth-share]', 40);
      expect(share.mock.calls[0][0].text).toBe('This is Mutya, my Moodeng. I build my credit with Moodeng Credit. https://moodeng.app');
      expect(says()).toBe('Thank you! +5 Pandesal');
      expect(w.spend).toBe(12);
      for (let i = 0; i < 8; i++) await settle(130);
      expect($('[data-topspend]')?.textContent).toBe('12');
      await tap('[data-testid=booth-share]', 40);
      expect(w.spend).toBe(12);
   });
   it('paid this week already; and nothing is promised when the server says nothing', async () => {
      await draw(
         worldOf((x) => (x.dress.share.done = true)),
         '/dress?photo=1'
      );
      expect(says()).toBe("You got this week's 5 Pandesal. You can still share.");
      act(() => root?.unmount());
      await draw(
         worldOf((x) => (x.dress.share.pay = 0)),
         '/dress?photo=1'
      );
      expect(says()).toBe('');
      act(() => root?.unmount());
      await draw(
         worldOf((x) => (x.dress.share.room = false)),
         '/dress?photo=1'
      );
      expect(says()).toBe('');
   });
   it('without a share sheet: the picture saved, the link copied, "Copied", and paid', async () => {
      const w = worldOf();
      await draw(w, '/dress?photo=1');
      nav({ clipboard: { writeText: () => Promise.resolve() } });
      await tap('[data-testid=booth-share]', 40);
      expect(says()).toBe('CopiedThank you! +5 Pandesal');
   });
   it('near and far, the backdrop is remembered, Filipino', async () => {
      box.locale = 'fil';
      await draw(worldOf(), '/dress?photo=1');
      await tap('[data-back="3"]', 260);
      await tap('[data-testid=booth-full]', 260);
      expect(drawn.specs.at(-1)).toMatchObject({
         full: true,
         backdrop: 3,
         title: 'Ang Moodeng ko',
         line: 'Nagbubuo ako ng credit sa Moodeng Credit.'
      });
      expect($('[data-piece=pose-smile]')).toBeNull();
      act(() => root?.unmount());
      await draw(worldOf(), '/dress?photo=1');
      expect(drawn.specs.at(-1)?.backdrop).toBe(3);
      expect(says()).toBe('I-share ito at makakuha ng 5 Pandesal, isang beses bawat linggo.');
   });
   it("the switch off: closed, also at the booth's own address", async () => {
      await draw(makeWorld('base'), '/dress?photo=1');
      expect($('[data-testid=dress-closed]')).not.toBeNull();
   });
   it('a pose alone dresses nobody: the dashboard stays as it was', async () => {
      let seen: unknown = 'not asked';
      const Probe = () => ((seen = useDressedDoll()), null);
      await draw(
         worldOf((x) => (x.dress.worn = { pose: 'pose-shy' })),
         '/',
         Probe
      );
      expect(seen).toBeNull();
      act(() => root?.unmount());
      await draw(
         worldOf((x) => (x.dress.worn = { top: 'top-ph_camisa.rose', pose: 'pose-shy' })),
         '/',
         Probe
      );
      expect(seen).toEqual({ worn: { top: 'top-ph_camisa.rose' }, alt: 'Your Moodeng' });
   });
});

describe('Morning Rush', () => {
   it('the sparks no longer share a name with the sound button', () => {
      const css = readFileSync('src/views/tansan/rush/rush.css', 'utf8');
      expect(css).not.toMatch(/\.spk\b/);
      expect(css).toContain('.tsn.rush .spark{');
      expect(readFileSync('src/views/tansan/rush/Cards.tsx', 'utf8')).toContain('className="bit spark"');
   });
});
