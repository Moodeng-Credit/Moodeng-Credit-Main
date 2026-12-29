import { act, createElement as h } from 'react';

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePreloadFilms } from '@/components/waiting/filmLoad';
import { filmTimeline } from '@/components/waiting/filmTimeline';
import type { FilmStep } from '@/components/waiting/filmTimeline';
import ReadingWait from '@/components/waiting/ReadingWait';
import { READING_FILMS, WAIT_FILMS } from '@/components/waiting/waitFilms';
import type { WaitFilmName } from '@/components/waiting/waitFilms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const motionOff = (off: boolean) =>
   vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
   );
const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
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
   const filmsIn = (html: string) => [...html.matchAll(/data-film="([a-z-]+)"/g)].map((match) => match[1]);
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
