import { act, createElement as h } from 'react';

import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadFilms, useFilmStill, wantsStill } from '@/components/waiting/filmLoad';
import { MoodengFilm } from '@/components/waiting/MoodengFilm';
import { MORE_FILMS } from '@/components/waiting/moreFilms';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Says = { saveData?: boolean; effectiveType?: string };
const lineIs = (says: Says | undefined) => {
   const line = says && Object.assign(new EventTarget(), says);
   Object.defineProperty(navigator, 'connection', { value: line, configurable: true });
   return line;
};
const motionOff = (off: boolean) =>
   vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
   );

beforeEach(() => motionOff(false));
afterEach(() => {
   Reflect.deleteProperty(navigator, 'connection');
   vi.unstubAllGlobals();
});

describe('one still picture instead of a film', () => {
   it.each<[string, Says | undefined, boolean]>([
      ['Data Saver is on', { saveData: true, effectiveType: '4g' }, true],
      ['2g', { saveData: false, effectiveType: '2g' }, true],
      ['slow 2g', { effectiveType: 'slow-2g' }, true],
      ['3g', { effectiveType: '3g' }, false],
      ['4g', { saveData: false, effectiveType: '4g' }, false],
      ['a browser that says nothing (Safari)', undefined, false]
   ])('%s', (_, says, still) => {
      lineIs(says);
      expect(wantsStill()).toBe(still);
   });

   it('motion turned off still counts, and a browser without matchMedia plays', () => {
      motionOff(true);
      expect(wantsStill()).toBe(true);
      vi.stubGlobal('matchMedia', undefined);
      expect(wantsStill()).toBe(false);
   });

   it('fetches no sheet ahead', () => {
      const asked: string[] = [];
      vi.stubGlobal(
         'Image',
         class {
            set src(value: string) {
               asked.push(value);
            }
         }
      );
      lineIs({ saveData: true });
      preloadFilms([MORE_FILMS.door]);
      expect(asked).toEqual([MORE_FILMS.door.still]);
   });

   it('the hook gives the same answer at once and when the line changes', async () => {
      const line = Object.assign(new EventTarget(), { saveData: false, effectiveType: '4g' });
      Object.defineProperty(navigator, 'connection', { value: line, configurable: true });
      const seen: boolean[] = [];
      const Probe = () => {
         seen.push(useFilmStill());
         return null;
      };
      const root = createRoot(document.createElement('div'));
      await act(async () => root.render(h(Probe)));
      expect(seen.at(-1)).toBe(false);
      line.saveData = true;
      await act(async () => void line.dispatchEvent(new Event('change')));
      expect(seen.at(-1)).toBe(true);
      await act(async () => root.unmount());
   });

   it('team pages (`always`) keep their film', async () => {
      lineIs({ saveData: true });
      const box = document.createElement('div');
      const root = createRoot(box);
      await act(async () => root.render(h(MoodengFilm, { scene: MORE_FILMS.door, always: true })));
      expect(box.innerHTML).toContain(MORE_FILMS.door.src);
      await act(async () => root.render(h(MoodengFilm, { scene: MORE_FILMS.door })));
      expect(box.innerHTML).not.toContain(MORE_FILMS.door.src);
      await act(async () => root.unmount());
   });
});
