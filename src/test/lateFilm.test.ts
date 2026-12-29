import { act, createElement as h } from 'react';

import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { filmTimeline } from '@/components/waiting/filmTimeline';
import LateFilm, { LATE_FILM_MS } from '@/components/waiting/LateFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scene = MORE_FILMS.door;
let box: HTMLDivElement;
let root: Root;
const pictures = () => [...box.querySelectorAll('img')].map((img) => img.getAttribute('src'));
const pageIs = (state: DocumentReadyState) => Object.defineProperty(document, 'readyState', { value: state, configurable: true });
const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));
const open = () => act(async () => root.render(h(LateFilm, { scene, box: { height: 144 } })));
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
   Reflect.deleteProperty(document, 'readyState');
   Reflect.deleteProperty(navigator, 'connection');
   vi.useRealTimers();
   vi.unstubAllGlobals();
});

describe('LateFilm', () => {
   it('asks for the sheet only after the page has loaded, plus a moment, in a box that keeps its size', async () => {
      pageIs('interactive');
      await open();
      const size = (box.firstElementChild as HTMLElement).style.cssText;
      expect(size).toContain('height: 144px');
      await wait(20_000);
      expect(pictures()).toEqual([scene.first]);
      await act(async () => void window.dispatchEvent(new Event('load')));
      await wait(LATE_FILM_MS - 1);
      expect(pictures()).not.toContain(scene.src);
      await wait(1);
      expect(pictures()).toContain(scene.src);
      expect((box.firstElementChild as HTMLElement).style.cssText).toBe(size);
   });

   it('a page that had loaded already: after the same moment', async () => {
      pageIs('complete');
      await open();
      await wait(LATE_FILM_MS - 1);
      expect(pictures()).toEqual([scene.first]);
      await wait(1);
      expect(pictures()).toContain(scene.src);
   });

   it('keeps the first picture until the film really moves', async () => {
      pageIs('complete');
      await open();
      await wait(LATE_FILM_MS);
      // The first picture is the box's own child; the sheet sits deeper. (No `:scope >` here: not every jsdom reads it the same.)
      const first = () => [...box.firstElementChild!.children].find((el) => el.tagName === 'IMG') ?? null;
      const sheet = [...box.querySelectorAll('img')].find((img) => img.getAttribute('src') === scene.src)!;
      await act(async () => void sheet.dispatchEvent(new Event('load')));
      expect(first()).not.toBeNull();
      const start = Object.assign(new Event('animationstart', { bubbles: true }), { animationName: filmTimeline(scene).name });
      await act(async () => void sheet.dispatchEvent(start));
      expect(first()).toBeNull();
      expect(box.querySelector('.opacity-0')).toBeNull();
   });

   it.each(['motion off', 'Data Saver'])('%s: the still picture, and never the sheet', async (why) => {
      if (why === 'motion off') motionOff(true);
      else Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
      pageIs('complete');
      await open();
      await wait(20_000);
      expect(pictures()).toEqual([scene.still]);
   });
});
