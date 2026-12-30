import { act, createElement as h } from 'react';

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type FilmStep, filmTimeline } from '@/components/waiting/filmTimeline';
import LoadFilm from '@/components/waiting/LoadFilm';
import { LOAD_FILM_LIMITS_KB, LOAD_FILM_MS, LOAD_FILMS, type LoadFilmName } from '@/components/waiting/loadFilms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const names = Object.keys(LOAD_FILMS) as LoadFilmName[];
const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
const publicFile = (file: string) => resolve('public', `.${file}`);
const stepsOf = (name: LoadFilmName) => {
   const film = LOAD_FILMS[name];
   return [...film.steps, ...('tail' in film ? (film.tail ?? []) : [])];
};

describe('the films of the short waits', () => {
   it.each(names)('%s: every step is in its sheet, every frame of the sheet is used, and a loop has no tail', (name) => {
      const film = LOAD_FILMS[name];
      const frames = stepsOf(name).map(frameOf);
      expect(Math.min(...frames)).toBe(0);
      expect(Math.max(...frames)).toBe(film.cols * film.rows - 1);
      expect(new Set(frames).size).toBe(film.cols * film.rows);
      if (film.loop) expect('tail' in film ? film.tail : undefined).toBeUndefined();
   });

   it.each(names)('%s: its pictures are in the app, each under its limit (people pay for mobile data)', (name) => {
      const film = LOAD_FILMS[name];
      const limits: Array<[string, number]> = [
         [film.src, LOAD_FILM_LIMITS_KB.sheet],
         [film.first, LOAD_FILM_LIMITS_KB.single],
         [film.still, LOAD_FILM_LIMITS_KB.single]
      ];
      for (const [file, most] of limits) {
         expect(existsSync(publicFile(file)), file).toBe(true);
         expect(statSync(publicFile(file)).size, file).toBeLessThanOrEqual(most * 1024);
      }
   });
});

describe('LoadFilm', () => {
   let box: HTMLDivElement;
   let root: Root;
   const pictures = () => [...box.querySelectorAll('img')].map((img) => img.getAttribute('src'));
   const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
   const open = (film: LoadFilmName, label = 'Loading') => act(async () => root.render(h(LoadFilm, { film, label })));
   const status = () => box.firstElementChild as HTMLElement;
   const motionOff = (off: boolean) =>
      vi.stubGlobal(
         'matchMedia',
         vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
      );

   beforeEach(() => {
      vi.useFakeTimers();
      motionOff(false);
      box = document.createElement('div');
      root = createRoot(box);
   });
   afterEach(async () => {
      await act(async () => root.unmount());
      Reflect.deleteProperty(navigator, 'connection');
      vi.useRealTimers();
      vi.unstubAllGlobals();
   });

   it.each(names)('%s: says its label to a screen reader and hides the pictures from it, in a box of its final size', async (name) => {
      await open(name, 'Loading requests');
      expect(status().getAttribute('role')).toBe('status');
      expect(status().getAttribute('aria-label')).toBe('Loading requests');
      expect(status().style.height).toBe('104px');
      const size = status().style.cssText;
      await wait(LOAD_FILM_MS);
      expect(status().style.cssText).toBe(size);
      for (const img of box.querySelectorAll('img')) expect(img.closest('[aria-hidden="true"]')).not.toBeNull();
   });

   it.each(names)('%s: asks for the sheet only when the wait gets long', async (name) => {
      const scene = LOAD_FILMS[name];
      await open(name);
      expect(pictures()).toEqual([scene.first]);
      await wait(LOAD_FILM_MS - 1);
      expect(pictures()).toEqual([scene.first]);
      await wait(1);
      expect(pictures()).toContain(scene.src);
   });

   it('keeps the first picture until the film really moves', async () => {
      const scene = LOAD_FILMS.receipt;
      await open('receipt');
      await wait(LOAD_FILM_MS);
      // The first picture is a direct child of the hidden layer; the sheet sits deeper. (No `:scope >`: not every jsdom reads it the same.)
      const first = () => [...status().firstElementChild!.children].find((el) => el.tagName === 'IMG');
      const sheet = [...box.querySelectorAll('img')].find((img) => img.getAttribute('src') === scene.src)!;
      await act(async () => void sheet.dispatchEvent(new Event('load')));
      expect(first()).toBeDefined();
      const start = Object.assign(new Event('animationstart', { bubbles: true }), { animationName: filmTimeline(scene).name });
      await act(async () => void sheet.dispatchEvent(start));
      expect(first()).toBeUndefined();
      expect(box.querySelector('.opacity-0')).toBeNull();
   });

   it.each(['motion off', 'Data Saver', 'a 2G line'])('%s: the still picture, and never the sheet', async (why) => {
      if (why === 'motion off') motionOff(true);
      else {
         const value = why === 'Data Saver' ? { saveData: true } : { effectiveType: '2g' };
         Object.defineProperty(navigator, 'connection', { value, configurable: true });
      }
      await open('receipt');
      await wait(20_000);
      expect(pictures()).toEqual([LOAD_FILMS.receipt.still]);
   });
});
