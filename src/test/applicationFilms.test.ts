import { createElement as h } from 'react';

import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { APPLICATION_FILMS, type ApplicationFilmName } from '@/components/waiting/applicationFilms';
import CallClockFilm from '@/components/waiting/CallClockFilm';
import { type FilmStep, filmTimeline } from '@/components/waiting/filmTimeline';
import HeroFilm from '@/components/waiting/HeroFilm';

import { callClock } from '@/lib/callClock';
import { ConnectHero } from '@/views/dashboard/components/connectKit';

const names = Object.keys(APPLICATION_FILMS) as ApplicationFilmName[];
const frameOf = (step: FilmStep) => (typeof step === 'number' ? step : step[0]);
const read = (file: string) => readFileSync(resolve(file), 'utf8');
const motionOff = (off: boolean) =>
   vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: off, addEventListener: vi.fn(), removeEventListener: vi.fn() })));

beforeEach(() => motionOff(false));
afterEach(() => vi.unstubAllGlobals());

describe('the films of the application', () => {
   it.each(names)('%s: every frame is in the sheet, its pictures are in the app and light enough for a phone', (name) => {
      const film = APPLICATION_FILMS[name];
      for (const step of [...film.steps, ...(film.tail ?? [])]) {
         expect(frameOf(step)).toBeGreaterThanOrEqual(0);
         expect(frameOf(step)).toBeLessThan(film.cols * film.rows);
      }
      const size = (file: string) => statSync(resolve('public', `.${file}`)).size;
      expect(size(film.src)).toBeLessThanOrEqual(92 * 1024);
      expect(size(film.first)).toBeLessThanOrEqual(14 * 1024);
      expect(size(film.still)).toBeLessThanOrEqual(14 * 1024);
      expect(film.name).toMatch(/^[a-z-]+$/);
   });

   it('have names of their own, or two films on one page would play each other', () => {
      const all = names.map((name) => filmTimeline(APPLICATION_FILMS[name]).name);
      expect(new Set(all).size).toBe(all.length);
   });

   it('keep the hippo box as big as the still picture, so no button moves', () => {
      const box = (html: string) => html.match(/h-\[\d+px\] w-\[\d+px\]/)?.[0];
      for (const small of [true, false]) {
         const still = renderToStaticMarkup(h(ConnectHero, { image: '/x.webp', title: 'Hi', small }));
         const film = renderToStaticMarkup(h(ConnectHero, { image: '/x.webp', title: 'Hi', small, film: h(HeroFilm, { film: 'plug', small }) }));
         expect(box(film)).toBe(box(still));
         expect(film).not.toContain('/x.webp');
      }
   });

   it('are one still picture with motion turned off', () => {
      motionOff(true);
      const html = renderToStaticMarkup(h(HeroFilm, { film: 'nameTag' }));
      expect(html).toContain('name-tag-still.webp');
      expect(html).not.toContain('name-tag.webp');
   });

   it('leave the sad picture for a missed call alone', () => {
      expect(read('src/views/dashboard/components/ConnectStep.tsx').match(/film=\{missedCall \? undefined/g)).toHaveLength(2);
   });
});

describe('the clock before the call', () => {
   const now = new Date(2026, 0, 10, 9, 30).getTime();
   const hours = (n: number) => now + n * 3_600_000;

   it('shows the time on their phone', () => {
      expect(callClock(hours(3), now)).toMatchObject({ hour: 285, minute: 180 });
   });

   it('marks the call only when a round clock can show it', () => {
      expect(callClock(hours(3), now).mark).toBe(15);
      expect(callClock(hours(12), now).mark).toBeNull();
      expect(callClock(hours(30), now).mark).toBeNull();
      expect(callClock(Number.NaN, now).mark).toBeNull();
   });

   it('gets her ready as the call comes near', () => {
      expect(callClock(Number.NaN, now).film).toBe('clockFar');
      expect(callClock(hours(20), now).film).toBe('clockFar');
      expect(callClock(hours(11), now).film).toBe('clockNear');
      expect(callClock(hours(1), now).film).toBe('clockSoon');
      expect(callClock(hours(-1), now).film).toBe('clockFar');
   });

   it('keeps the hands and the mark with motion turned off: they are the time, not a movement', () => {
      motionOff(true);
      const html = renderToStaticMarkup(h(CallClockFilm, { startsMs: hours(3), now }));
      expect(html).toContain('call-mark');
      expect(html).toContain('clock-near.webp');
   });
});
