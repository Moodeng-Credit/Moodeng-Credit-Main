import { act, createElement as h } from 'react';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Loading from '@/components/Loading';
import { usePreloadFilms } from '@/components/waiting/filmLoad';
import { filmTimeline, stepTimes } from '@/components/waiting/filmTimeline';
import type { FilmStep } from '@/components/waiting/filmTimeline';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS, WAIT_FILMS } from '@/components/waiting/waitFilms';
import type { WaitFilmName } from '@/components/waiting/waitFilms';

import { STORIES, type StoryKind } from '@/app/screen/hippoStories';
import HippoStory from '@/app/screen/HippoStory';
import { HippoOrbit } from '@/app/verify/HippoOrbit';
import { CONNECT_HIPPOS, StepCelebration } from '@/views/dashboard/components/connectKit';
import GrowingWalletHippo from '@/views/onboarding/GrowingWalletHippo';

vi.mock('@/lib/uiSounds', async (original) => ({ ...(await original<object>()), playSuccess: vi.fn() }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const motionOff = (off: boolean) =>
   vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
   );
const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
const filmsIn = (html: string) => [...html.matchAll(/data-film="([a-z-]+)"/g)].map((match) => match[1]);
const names = Object.keys(WAIT_FILMS) as WaitFilmName[];
const read = (file: string) => readFileSync(resolve(file), 'utf8');

beforeEach(() => motionOff(false));
afterEach(() => {
   vi.useRealTimers();
   vi.unstubAllGlobals();
});

describe('the films of the waits', () => {
   it.each(names)('%s: every frame is in the sheet, its pictures are in the app and light enough for a phone', (name) => {
      const film = WAIT_FILMS[name];
      for (const step of [...film.steps, ...(film.tail ?? [])]) {
         expect(frameOf(step)).toBeGreaterThanOrEqual(0);
         expect(frameOf(step)).toBeLessThan(film.cols * film.rows);
      }
      for (const file of [film.src, film.first, film.still])
         expect(statSync(resolve('public', `.${file}`)).size, file).toBeLessThanOrEqual(120 * 1024);
      expect(film.name).toMatch(/^[a-z-]+$/);
   });
});

describe('the reading box', () => {
   const box = (props: Record<string, unknown> = {}) => renderToStaticMarkup(h(ReadingWait, { lang: 'en', ...props }));

   it('shows her putting papers in the letter box while they are sent, and reading while they are read', () => {
      expect(filmsIn(box({ stage: 'sending', progress: { done: 1, total: 3 } }))).toEqual(['strip-send']);
      expect(filmsIn(box({ stage: 'reading' }))).toEqual(['strip-read']);
      expect(filmsIn(box())).toEqual(['strip-read']);
   });

   it('has no happy end: nothing is known yet, so both films only go round', () => {
      for (const film of READING_FILMS) {
         expect(film.loop).toBe(true);
         expect(film.tail).toBeUndefined();
      }
      // Long enough that two minutes of waiting do not look like a short loop.
      expect(filmTimeline(WAIT_FILMS.stripRead).totalMs).toBeGreaterThan(15_000);
   });

   it('is one still picture with motion turned off, and none where a story already shows her reading', () => {
      motionOff(true);
      const html = box();
      expect(html).toContain('strip-read-still.webp');
      expect(html).not.toContain('strip-read.webp');
      expect(filmsIn(box({ art: false }))).toEqual([]);
      expect(read('src/app/documents/page.tsx')).toContain('<ReadingWait art={false}');
   });

   it('keeps the desk on its spot when sending turns into reading', () => {
      const [send, reading] = READING_FILMS;
      expect([send.w, send.h, send.cols, send.rows]).toEqual([reading.w, reading.h, reading.cols, reading.rows]);
   });

   it('is fetched ahead by every screen that shows it', () => {
      const files = (dir: string): string[] =>
         readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
            entry.isDirectory()
               ? entry.name === 'test'
                  ? []
                  : files(join(dir, entry.name))
               : /\.tsx$/.test(entry.name)
                 ? [join(dir, entry.name)]
                 : []
         );
      const hosts = files(resolve('src')).filter((file) => readFileSync(file, 'utf8').includes('<ReadingWait'));
      expect(hosts.length).toBeGreaterThanOrEqual(10);
      for (const host of hosts) expect(readFileSync(host, 'utf8'), host).toContain('usePreloadFilms(READING_FILMS,');
   });
});

describe('the stories of the waits', () => {
   const kinds = Object.keys(STORIES) as StoryKind[];
   const story = (kind: StoryKind, props: Record<string, unknown> = {}) => renderToStaticMarkup(h(HippoStory, { kind, ...props }));

   it.each(kinds)('%s: no happy picture and no "done" words before the app says so', (kind) => {
      const { film, doneFilm, doneLine } = STORIES[kind];
      expect(filmsIn(story(kind))).toEqual([film.name]);
      expect(story(kind)).not.toContain(doneLine);
      if (!doneFilm) return;
      expect(filmsIn(story(kind, { done: true }))).toEqual([doneFilm.name]);
      expect(story(kind, { done: true })).toContain(doneLine);
      // The frames of the happy end are never part of the wait.
      if (film.src !== doneFilm.src) return;
      const happy = [...doneFilm.steps, ...(doneFilm.tail ?? [])].map(frameOf);
      expect(film.steps.map(frameOf).filter((frame) => happy.includes(frame))).toEqual([]);
   });

   it('every kind has its own film', () => {
      expect(new Set(kinds.map((kind) => STORIES[kind].film.src)).size).toBe(kinds.length);
   });

   it('says nothing the film does not know: no "nice one", no stamp, nobody "is watching"', () => {
      const words = kinds.flatMap((kind) => STORIES[kind].lines.map(([, text]) => text)).join(' ');
      expect(words).not.toMatch(/Nice one|Stamping|Filing it|team is watching/);
   });

   it('keeps the words the page gives ("Uploading 2 of 3…")', () => {
      const html = story('docsend', { caption: 'Uploading 2 of 3…' });
      expect(html).toContain('Uploading 2 of 3…');
      expect(filmsIn(html)).toEqual(['strip-send']);
   });

   it('is one still picture with motion turned off', () => {
      motionOff(true);
      for (const kind of kinds) {
         expect(story(kind)).toContain(STORIES[kind].film.still);
         expect(story(kind)).not.toContain(STORIES[kind].film.src);
      }
   });

   it('changes the words with the part of the film they belong to', async () => {
      vi.useFakeTimers();
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(HippoStory, { kind: 'camera' })));
      const { starts, totalMs } = stepTimes(WAIT_FILMS.camera);
      expect(box.textContent).toContain('Getting your camera ready 🎥');
      await act(async () => vi.advanceTimersByTime(starts[3]));
      expect(box.textContent).toContain('Turning on the light 💡');
      await act(async () => vi.advanceTimersByTime(starts[9] - starts[3]));
      expect(box.textContent).toContain('Ready… action! 🎬');
      // Round again, also when the film has not loaded.
      await act(async () => vi.advanceTimersByTime(totalMs - starts[9]));
      expect(box.textContent).toContain('Getting your camera ready 🎥');
      await act(async () => root.unmount());
   });

   it('grow stays on its last words: it plays once', async () => {
      vi.useFakeTimers();
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(HippoStory, { kind: 'grow', tone: 'light' })));
      await act(async () => vi.advanceTimersByTime(20_000));
      expect(box.textContent).toContain('Almost ready ✨');
      await act(async () => root.unmount());
   });

   it('is fetched before the wait, and never beside a send', () => {
      expect(read('src/app/screen/page.tsx')).toContain("usePreloadFilms(STORY_FILMS.camera, state === 'idle')");
      expect(read('src/app/screen/page.tsx')).toContain(
         "usePreloadFilms(STORY_FILMS.send, state === 'recording' || (state === 'review' && !busy))"
      );
      expect(read('src/app/screen/page.tsx')).toContain('usePreloadFilms(STORY_FILMS.doc, !busy && ');
      expect(read('src/app/screen/LivePhoto.tsx')).toMatch(/usePreloadFilms\(STORY_FILMS\.photo,(?!.*(uploading|checked))/);
   });
});

describe('the ID check', () => {
   const mark = (mode: 'orbit' | 'orbit-success') => renderToStaticMarkup(h(HippoOrbit, { mode }));
   const TICK = 'M2 5l2 2 4-4';

   it('shows no result while it checks: no tick, no full ring, no card held up', () => {
      const html = mark('orbit');
      expect(filmsIn(html)).toEqual(['idface']);
      expect(html).not.toContain(TICK);
      expect(html).toContain('stroke-dashoffset="579"');
      expect(WAIT_FILMS.idFace.loop).toBe(true);
      const happy = [...WAIT_FILMS.idFaceDone.steps, ...WAIT_FILMS.idFaceDone.tail!].map(frameOf);
      expect(WAIT_FILMS.idFace.steps.map(frameOf).filter((frame) => happy.includes(frame))).toEqual([]);
   });

   it('is happy, with the tick and the full ring, only once the check has passed', () => {
      const html = mark('orbit-success');
      expect(filmsIn(html)).toEqual(['idface-done']);
      expect(html).toContain(TICK);
      expect(html).toContain('stroke-dashoffset="0"');
      // One screen of the page passes it: the one after the check went through.
      expect(read('src/app/verify/page.tsx').split('visual="orbit-success"')).toHaveLength(2);
   });

   it('stands still with motion turned off', () => {
      motionOff(true);
      for (const mode of ['orbit', 'orbit-success'] as const) {
         expect(mark(mode)).not.toContain('idface.webp');
         expect(mark(mode)).not.toContain('animation:');
      }
   });
});

describe('the app opening', () => {
   it('shows one light still at once, and moves only when the sheet is there', async () => {
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(Loading)));
      expect(box.querySelector('[role=status]')?.getAttribute('aria-label')).toBe('Loading Moodeng');
      expect(box.querySelector('.loading-still')?.getAttribute('src')).toBe('/hippos/film/head-first.webp');
      expect(box.querySelectorAll('.loading-track span')).toHaveLength(3);
      expect(box.querySelector('.is-playing')).toBeNull();
      await act(async () => box.querySelector('.loading-sheet')?.dispatchEvent(new Event('load')));
      expect(box.querySelector('.is-playing')).not.toBeNull();
      await act(async () => root.unmount());
   });

   it('weighs almost nothing, and brings no film player into the first load', () => {
      const size = (file: string) => statSync(resolve('public/hippos/film', file)).size;
      expect(size('head-first.webp')).toBeLessThan(8 * 1024);
      expect(size('head.webp')).toBeLessThan(40 * 1024);
      expect(read('src/components/Loading.tsx')).not.toMatch(/from '@\/components\/waiting/);
   });

   it('never fetches the sheet with motion turned off', () => {
      expect(renderToStaticMarkup(h(Loading))).toMatch(
         /<source media="\(prefers-reduced-motion: reduce\)" srcSet="\/hippos\/film\/head-first\.webp"/
      );
   });
});

describe('the first splash, before the app is there (index.html)', () => {
   const page = read('index.html');
   const splash = page.slice(page.indexOf('<div id="boot-splash"'), page.indexOf('<script type="module"'));
   const { grow } = WAIT_FILMS;

   it('plays the plant film of the app: the same frames for the same time', () => {
      for (const [name, steps] of [
         ['boot-grow', grow.steps],
         ['boot-clap', grow.tail!]
      ] as const) {
         const { starts, totalMs } = stepTimes({ steps, fps: grow.fps });
         const moves = [
            ...page
               .split(`@keyframes ${name} {`)[1]
               .split('\n         }')[0]
               .matchAll(/([\d.]+)%.*translate3d\((.*?), (.*?), 0\)/g)
         ];
         expect(moves.map(([, , x, y]) => Math.round(Math.abs(parseFloat(x) / 25) + Math.abs(parseFloat(y) / 33.333) * 4))).toEqual(
            steps.map(frameOf)
         );
         moves.forEach(([, at], i) => expect((Number(at) / 100) * totalMs).toBeCloseTo(starts[i], 0));
         expect(page).toContain(`${name} ${totalMs}ms step-end`);
      }
   });

   it('shows one still at once, and moves only when the sheet is there', () => {
      const box = document.createElement('div');
      box.innerHTML = splash;
      const [still, film] = [...box.querySelectorAll('img')];
      expect([still.getAttribute('src'), film.getAttribute('src')]).toEqual([grow.first, grow.src]);
      expect(film.getAttribute('onload')).toBe("(this.closest('.f')||{}).className='f on'");
      expect(film.parentElement!.parentElement!.className).toBe('f');
      // Motion off: one still, and the sheet is never asked for.
      const calm = [...box.querySelectorAll('source')];
      expect(calm.map((source) => source.getAttribute('srcset'))).toEqual([grow.still, grow.still]);
      expect(calm.every((source) => source.getAttribute('media') === '(prefers-reduced-motion: reduce)')).toBe(true);
   });

   it('the picture may come after the app took the shell away: nothing to turn on, and no error', () => {
      const film = () => {
         const box = document.createElement('div');
         box.innerHTML = splash;
         const img = box.querySelector<HTMLImageElement>('img.film')!;
         const loaded = () => new Function(img.getAttribute('onload')!).call(img);
         return { img, loaded, frame: box.querySelector('.f')! };
      };
      const there = film();
      there.loaded();
      expect(there.frame.className).toBe('f on');

      const alone = film();
      alone.img.remove();
      expect(alone.img.parentNode).toBeNull();
      expect(alone.loaded).not.toThrow();
      expect(alone.frame.className).toBe('f');

      const inPicture = film();
      inPicture.img.parentElement!.remove();
      expect(inPicture.img.parentNode!.parentNode).toBeNull();
      expect(inPicture.loaded).not.toThrow();
      expect(inPicture.frame.className).toBe('f');
   });

   it('weighs no more than the four pictures it had (65 KB)', () => {
      const size = (file: string) => statSync(resolve(`public${file}`)).size;
      expect(size(grow.first)).toBeLessThan(10 * 1024);
      expect(size(grow.first) + size(grow.src)).toBeLessThan(65_508);
   });
});

describe('the wallet that grows', () => {
   const open = async () => {
      const box = document.createElement('div');
      const root = createRoot(box);
      const show = (phase: 'securing' | 'creating' | 'saving' | 'done' | null) =>
         act(async () => root.render(h(GrowingWalletHippo, { phase })));
      const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
      return {
         box,
         root,
         show,
         wait,
         film: () => filmsIn(box.innerHTML),
         alt: () => box.querySelector('[role=img]')?.getAttribute('aria-label')
      };
   };

   it('shows one age for each real step, one at a time, and the wallet only at the end', async () => {
      vi.useFakeTimers();
      const { box, root, show, wait, film, alt } = await open();
      await show(null);
      // Before the button: the baby stands still, just where and as big as her film starts. No wallet, no confetti.
      const place = () => box.querySelector<HTMLElement>('[role=img]')!.style.transform;
      expect(film()).toEqual([]);
      expect([...box.querySelectorAll('img')].map((img) => img.getAttribute('src'))).toEqual(['/hippos/film/ages-baby.webp']);
      expect(alt()).toBe('Baby hippo holding a coin');
      expect(box.querySelector('.connect-sprinkle')).toBeNull();
      const before = place();
      await show('securing');
      expect(place()).toBe(before);
      await wait(0);
      expect(film()).toEqual(['ages-baby']);
      expect(alt()).toBe('Baby hippo holding a coin');
      // However long the step takes, she does not get ahead of it.
      await wait(20_000);
      expect(film()).toEqual(['ages-baby']);
      // Done in a blink: every age is still seen, 520 ms apart.
      await show('done');
      for (const [name, words] of [
         ['ages-child', 'Young hippo holding a stack of coins'],
         ['ages-saver', 'Hippo saving a coin in a piggy bank'],
         ['ages-grown', 'Grown-up hippo holding its new wallet']
      ]) {
         await wait(519);
         expect(film()).not.toEqual([name]);
         await wait(1);
         expect(film()).toEqual([name]);
         expect(alt()).toBe(words);
      }
      // Failed or cancelled: straight back to the start.
      await show(null);
      expect(film()).toEqual([]);
      expect(alt()).toBe('Baby hippo holding a coin');
      await act(async () => root.unmount());
   });

   it('has the wallet and the stars in no other row than the last', () => {
      for (const film of [WAIT_FILMS.walletBaby, WAIT_FILMS.walletChild, WAIT_FILMS.walletSaver])
         for (const step of [...film.steps, ...film.tail!]) expect(frameOf(step)).toBeLessThan(12);
      for (const step of [...WAIT_FILMS.walletGrown.steps, ...WAIT_FILMS.walletGrown.tail!])
         expect(frameOf(step)).toBeGreaterThanOrEqual(12);
      // The first look at every age fits before the next one may come.
      for (const film of [WAIT_FILMS.walletBaby, WAIT_FILMS.walletChild, WAIT_FILMS.walletSaver])
         expect(
            film.steps.reduce((sum: number, step) => sum + (typeof step === 'number' ? 1000 / film.fps : step[1]), 0)
         ).toBeLessThanOrEqual(520);
   });
});

describe('a sign-up step is done', () => {
   const props = { title: 'Facebook connected!', onDone: () => undefined };
   const page = (more: Record<string, unknown>) => renderToStaticMarkup(h(StepCelebration, { ...props, ...more } as never));

   it('jumps only with the cheering picture; other pictures and films stay as they are', () => {
      expect(filmsIn(page({ image: CONNECT_HIPPOS.approved }))).toEqual(['burst']);
      const other = page({ image: CONNECT_HIPPOS.call });
      expect(filmsIn(other)).toEqual([]);
      expect(other).toContain(CONNECT_HIPPOS.call);
      const own = page({ image: CONNECT_HIPPOS.approved, art: h('i', null, 'own film') });
      expect(filmsIn(own)).toEqual([]);
      expect(own).toContain('own film');
   });

   it('gives her the rosette only when she has landed', async () => {
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(StepCelebration, { ...props, image: CONNECT_HIPPOS.approved })));
      const rosette = () => box.querySelector('img[src$="rosette.webp"]')!.className;
      const sheet = [...box.querySelectorAll('[data-film="burst"] img')].find((img) => img.getAttribute('src')?.endsWith('/burst.webp'))!;
      expect(rosette()).toContain('opacity-0');
      await act(async () => sheet.dispatchEvent(new Event('load')));
      expect(rosette()).toContain('opacity-0');
      const end = Object.assign(new Event('animationend', { bubbles: true }), {
         animationName: filmTimeline(WAIT_FILMS.stepDone).name
      });
      await act(async () => sheet.dispatchEvent(end));
      expect(rosette()).not.toContain('opacity-0');
      await act(async () => root.unmount());
   });

   it('still gives her the rosette when the film never loads', async () => {
      vi.useFakeTimers();
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(StepCelebration, { ...props, image: CONNECT_HIPPOS.approved })));
      const rosette = () => box.querySelector('img[src$="rosette.webp"]')!.className;
      const sheet = [...box.querySelectorAll('[data-film="burst"] img')].find((img) => img.getAttribute('src')?.endsWith('/burst.webp'))!;
      await act(async () => sheet.dispatchEvent(new Event('error')));
      // Not in the middle of a jump that may still come.
      await act(async () => vi.advanceTimersByTime(filmTimeline(WAIT_FILMS.stepDone).totalMs));
      expect(rosette()).toContain('opacity-0');
      await act(async () => vi.advanceTimersByTime(2000));
      expect(rosette()).not.toContain('opacity-0');
      await act(async () => root.unmount());
   });

   it('stands still with the rosette at once with motion turned off', () => {
      motionOff(true);
      const html = page({ image: CONNECT_HIPPOS.approved });
      expect(html).toContain('burst-still.webp');
      expect(html).not.toContain('/burst.webp');
      expect(html).toContain('rosette.webp');
      expect(html).not.toContain('opacity-0');
   });
});

describe('usePreloadFilms', () => {
   let root: Root;
   let asked: string[];
   const Screen = ({ when }: { when: boolean }) => {
      usePreloadFilms(READING_FILMS, when);
      return null;
   };
   beforeEach(() => {
      vi.useFakeTimers();
      asked = [];
      vi.stubGlobal(
         'Image',
         class {
            set src(url: string) {
               asked.push(url);
            }
         }
      );
      root = createRoot(document.createElement('div'));
   });
   afterEach(async () => act(async () => root.unmount()));

   it('fetches a moment after the screen has opened, never at once', async () => {
      await act(async () => root.render(h(Screen, { when: true })));
      expect(asked).toEqual([]);
      await act(async () => vi.advanceTimersByTime(1200));
      expect(asked).toContain(WAIT_FILMS.stripRead.src);
      expect(asked).toContain(WAIT_FILMS.stripSend.src);
   });

   it('never starts beside a send: the first bytes of the papers come first', async () => {
      await act(async () => root.render(h(Screen, { when: true })));
      await act(async () => vi.advanceTimersByTime(800));
      await act(async () => root.render(h(Screen, { when: false })));
      await act(async () => vi.advanceTimersByTime(10_000));
      expect(asked).toEqual([]);
   });

   it('fetches only the still pictures with motion turned off', async () => {
      motionOff(true);
      await act(async () => root.render(h(Screen, { when: true })));
      await act(async () => vi.advanceTimersByTime(1200));
      expect(asked).toEqual(READING_FILMS.map((film) => film.still));
   });
});
