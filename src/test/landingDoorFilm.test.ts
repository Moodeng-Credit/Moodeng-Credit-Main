import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MORE_FILMS } from '@/components/waiting/moreFilms';

// The home page's own "open in Chrome / Safari" screen (public/landing/open-in-browser.js, plain script) plays the same
// door film as the app. It can't import the app's numbers, so this holds the two copies equal.
const SCRIPT = readFileSync(resolve(process.cwd(), 'public/landing/open-in-browser.js'), 'utf8');
const FB_ANDROID =
   'Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 Chrome/155.0.0.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/540.0.0.0;]';

type Door = { src: string; first: string; still: string; cols: number; rows: number; steps: number[][]; tail: number[][] };

const doorOf = (script: string): Door => {
   const literal = /var DOOR_FILM = (\{[\s\S]*?\n\s*\});/.exec(script)?.[1];
   if (!literal) throw new Error('DOOR_FILM not found in open-in-browser.js');
   return new Function(`return ${literal}`)() as Door;
};

describe('home page "open in Chrome / Safari" screen: the door film', () => {
   const originalUserAgent = navigator.userAgent;
   let asked: string[];

   beforeEach(() => {
      asked = [];
      vi.useFakeTimers();
      window.localStorage.clear();
      document.body.innerHTML = '';
      Object.defineProperty(navigator, 'userAgent', { value: FB_ANDROID, configurable: true });
      vi.stubGlobal(
         'fetch',
         vi.fn(async () => ({ ok: true, json: async () => true }))
      );
      vi.stubGlobal(
         'Image',
         class {
            onload?: () => void;
            set src(value: string) {
               asked.push(value);
               this.onload?.();
            }
         }
      );
   });

   afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, 'connection');
      Object.defineProperty(navigator, 'userAgent', { value: originalUserAgent, configurable: true });
      document.body.innerHTML = '';
      document.documentElement.style.overflow = '';
   });

   const start = async () => {
      new Function(SCRIPT)();
      await vi.advanceTimersByTimeAsync(0);
      const box = document.querySelector<HTMLElement>('[data-iab-door]');
      if (!box) throw new Error('the door is not on the screen');
      return box;
   };

   it('has the same numbers and pictures as the app', () => {
      const { src, first, still, cols, rows, steps, tail } = MORE_FILMS.door;
      expect(doorOf(SCRIPT)).toEqual({ src, first, still, cols, rows, steps, tail });
   });

   it('no longer names the old pictures', () => {
      expect(SCRIPT).not.toMatch(/hippo-(chrome|safari)\.webp/);
   });

   it('shows the first picture at once, asks for the sheet 600 ms later, and stops when closed', async () => {
      const box = await start();
      expect(box.style.backgroundImage).toContain('door-first.webp');
      await vi.advanceTimersByTimeAsync(599);
      expect(asked).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(asked).toEqual([MORE_FILMS.door.src]);
      expect(box.style.backgroundImage).toContain('/door.webp');
      document.querySelector<HTMLButtonElement>('[data-iab-continue]')?.click();
      await vi.advanceTimersByTimeAsync(3000);
      expect(vi.getTimerCount()).toBe(0);
   });

   it('saving data: the still picture, and the sheet is never asked for', async () => {
      Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true });
      const box = await start();
      expect(box.style.backgroundImage).toContain('door-still.webp');
      await vi.advanceTimersByTimeAsync(5000);
      expect(asked).toEqual([]);
   });
});
