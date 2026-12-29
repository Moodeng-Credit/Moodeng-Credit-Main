import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { type FilmStep, filmTimeline } from '@/components/waiting/filmTimeline';
import { MORE_FILM_LIMITS_KB, MORE_FILMS, type MoreFilmName } from '@/components/waiting/moreFilms';

const names = Object.keys(MORE_FILMS) as MoreFilmName[];
const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
const publicFile = (file: string) => resolve('public', `.${file}`);
const SHEET: Record<MoreFilmName, Exclude<keyof typeof MORE_FILM_LIMITS_KB, 'single'>> = {
   keep: 'keep',
   parcelOpen: 'parcel',
   parcelRest: 'parcel',
   door: 'door',
   mailbox: 'mailbox'
};

describe('the four more films', () => {
   it.each(names)('%s: every frame is in its sheet, and a loop has no tail', (name) => {
      const film = MORE_FILMS[name];
      const tail = 'tail' in film ? film.tail : undefined;
      for (const step of [...film.steps, ...(tail ?? [])]) {
         expect(frameOf(step)).toBeGreaterThanOrEqual(0);
         expect(frameOf(step)).toBeLessThan(film.cols * film.rows);
      }
      if (film.loop) expect(tail).toBeUndefined();
      expect(film.name).toMatch(/^[a-z-]+$/);
   });

   it.each(names)('%s: its pictures are in the app, each under its limit (people pay for mobile data)', (name) => {
      const film = MORE_FILMS[name];
      const limits: Array<[string, number]> = [
         [film.src, MORE_FILM_LIMITS_KB[SHEET[name]]],
         [film.first, MORE_FILM_LIMITS_KB.single],
         [film.still, MORE_FILM_LIMITS_KB.single]
      ];
      for (const [file, most] of limits) {
         expect(existsSync(publicFile(file)), file).toBe(true);
         expect(statSync(publicFile(file)).size, file).toBeLessThanOrEqual(most * 1024);
      }
   });

   it('have names of their own, or two films on one page would play each other', () => {
      expect(new Set(names.map((name) => filmTimeline(MORE_FILMS[name]).name)).size).toBe(names.length);
   });

   it('the two parcel films share one sheet and one calm tail', () => {
      const { parcelOpen, parcelRest } = MORE_FILMS;
      for (const key of ['src', 'w', 'h', 'cols', 'rows'] as const) expect(parcelRest[key]).toBe(parcelOpen[key]);
      expect(parcelRest.tail).toEqual(parcelOpen.tail);
   });
});
